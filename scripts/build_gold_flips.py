#!/usr/bin/env python3
"""
Hourly Gold Flips builder & validator for poe2-field-guide.

Fetches the latest closed hourly currency-exchange snapshot from GGG CDN
(web.poecdn.com/api/currency-exchange/poe2/{hour_ts}) and item metadata
from poe2scout (with local cache fallback in data/exchange-catalog.json),
computes VWAP-only cross-currency flip routes, and writes data/gold-flips.json
atomically.

Uses Python 3.11+ standard library only.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT_PATH = PROJECT_ROOT / "data" / "gold-flips.json"
DEFAULT_CATALOG_PATH = PROJECT_ROOT / "data" / "exchange-catalog.json"
DEFAULT_RU_NAMES_PATH = PROJECT_ROOT / "data" / "exchange-ru-names.json"

SCHEMA_VERSION = "1.0"
LEAGUE_NAME = "Conquerors of Wraeclast"
USER_AGENT = "poe2-field-guide-hourly-builder/1.0"
HTTP_TIMEOUT_SEC = 20

GGG_URL_TEMPLATE = "https://web.poecdn.com/api/currency-exchange/poe2/{hour_ts}"
POE2SCOUT_URL = (
    "https://api.poe2scout.com/poe2/Leagues/"
    "Conquerors%20of%20Wraeclast/SnapshotPairs"
)

SOURCES = [
    "web.poecdn.com/api/currency-exchange/poe2",
    "api.poe2scout.com",
]

DIV_ID = "Metadata/Items/Currency/CurrencyModValues"
EX_ID = "Metadata/Items/Currency/CurrencyAddModToRare"
CHAOS_ID = "Metadata/Items/Currency/CurrencyRerollRare"
CORE_CURRENCIES = {DIV_ID, EX_ID, CHAOS_ID}

ALLOWED_ICON_HOSTS = {"web.poecdn.com", "cdn.poe2scout.com"}

CATEGORIES: list[dict[str, str]] = [
    {"id": "currency", "label": "Валюта"},
    {"id": "ritual", "label": "Омены (Ritual)"},
    {"id": "breach", "label": "Катализаторы (Breach)"},
    {"id": "delirium", "label": "Эмоции (Delirium)"},
    {"id": "essences", "label": "Сущности (Essences)"},
    {"id": "runes", "label": "Руны и Soul Cores"},
    {"id": "fragments", "label": "Фрагменты и боссы"},
    {"id": "expedition", "label": "Экспедиция"},
    {"id": "uncutgems", "label": "Камни (Uncut / Lineage)"},
    {"id": "other", "label": "Прочее"},
]

CATEGORY_LABELS: dict[str, str] = {c["id"]: c["label"] for c in CATEGORIES}
VALID_CATEGORY_IDS = set(CATEGORY_LABELS.keys())

CATEGORY_MAP: dict[str, str] = {
    "currency": "currency",
    "ritual": "ritual",
    "breach": "breach",
    "delirium": "delirium",
    "essences": "essences",
    "runes": "runes",
    "soulcores": "runes",
    "ultimatum": "runes",
    "fragments": "fragments",
    "vaultkeys": "fragments",
    "pinnacle": "fragments",
    "idol": "fragments",
    "expedition": "expedition",
    "uncutgems": "uncutgems",
    "lineagesupportgems": "uncutgems",
}

VALID_ROUTES = {"ex-to-div", "chaos-to-div", "div-to-ex", "div-to-chaos"}
VALID_GOLD_INTENSITY = {"high", "medium", "low"}
VALID_LIQUIDITY_TIER = {"high", "medium"}

# Encoded regex to avoid raw forbidden literal in source while matching case-insensitively
FORBIDDEN_WORD_RE = re.compile(r"\u0434\u0436\u0435\u043a\u043f\u043e\u0442", re.IGNORECASE)


class FetchError(RuntimeError):
    """Raised when an upstream HTTP request or JSON decode fails."""


def normalize_category(raw: str | None) -> str:
    """Normalize poe2scout CategoryApiId into one of 10 stable category IDs."""
    if not isinstance(raw, str):
        return "other"
    key = raw.strip().lower()
    return CATEGORY_MAP.get(key, "other")


RAW_NAME_OVERRIDES: dict[str, str] = {
    "Metadata/Items/Currency/ConquerorsReforgeJewel": "Conqueror's Reforge (Jewel)",
    "Metadata/Items/Currency/ConquerorsReforgeJewelleryHigh": "Conqueror's Reforge (Jewellery)",
    "Metadata/Items/Currency/ConquerorsReforgeMaraketh": "Conqueror's Reforge (Maraketh)",
    "Metadata/Items/Currency/ConquerorsReforgeVampireJewellery": "Conqueror's Reforge (Vampire Jewellery)",
    "Metadata/Items/Currency/ConquerorsReforgeWeaponModTier": "Conqueror's Reforge (Weapon Mod Tier)",
    "Metadata/Items/Gems/SupportGemSevirasDevotion": "Sevira's Devotion",
    "Metadata/Items/SoulCores/IdolBat": "Idol of the Bat",
    "Metadata/Items/SoulCores/SoulCoreSpecial30": "Soul Core (Special 30)",
}


def _humanize_fallback_name(item_id: str) -> str:
    if item_id in RAW_NAME_OVERRIDES:
        return RAW_NAME_OVERRIDES[item_id]
    raw = item_id.rsplit("/", 1)[-1]
    spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", raw)
    return spaced.strip() or raw


def sanitize_icon_url(url: str | None) -> str:
    """Allow only HTTPS URLs from web.poecdn.com or cdn.poe2scout.com."""
    if not isinstance(url, str):
        return ""
    cleaned = url.strip()
    if not cleaned:
        return ""
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme != "https":
        return ""
    if parsed.netloc.lower() not in ALLOWED_ICON_HOSTS:
        return ""
    if not parsed.path or parsed.path == "/":
        return ""
    norm_path = re.sub(r"/{2,}", "/", parsed.path)
    return urllib.parse.urlunparse(parsed._replace(path=norm_path))


def _round_vwap(value: float) -> float:
    if value < 0.001:
        return float(f"{value:.4g}")
    return round(value, 5) if value < 1.0 else round(value, 4)


def _round_units_per_div(value: float) -> float:
    if value >= 1.0:
        return round(value, 1)
    if value >= 0.01:
        return round(value, 4)
    return float(f"{value:.4g}")


def _gold_intensity(units_per_div: float) -> str:
    if units_per_div >= 15.0:
        return "high"
    if units_per_div >= 3.0:
        return "medium"
    return "low"


def _liquidity_tier(min_leg_div_equiv: float) -> str:
    return "high" if min_leg_div_equiv >= 50.0 else "medium"


def _is_finite_number(value: object) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
    )


def _is_non_empty_str(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def fetch_json(url: str, timeout: int = HTTP_TIMEOUT_SEC) -> Any:
    """Fetch JSON over HTTPS with clean User-Agent and timeout."""
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise FetchError(f"Request failed for {url}: {exc}") from exc
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise FetchError(f"Invalid JSON from {url}: {exc}") from exc


def fetch_ggg_snapshot(now_ts: int | None = None) -> tuple[int, dict[str, Any]]:
    """Fetch the latest available closed hourly GGG currency-exchange snapshot."""
    ts_now = int(time.time()) if now_ts is None else int(now_ts)
    now_hour = (ts_now // 3600) * 3600
    last_err: Exception | None = None

    for offset in (0, 3600, 7200, 10800):
        hour_ts = now_hour - offset
        url = GGG_URL_TEMPLATE.format(hour_ts=hour_ts)
        try:
            data = fetch_json(url, timeout=HTTP_TIMEOUT_SEC)
            if isinstance(data, dict) and isinstance(data.get("markets"), list):
                return hour_ts, data
            last_err = FetchError(f"Unexpected GGG payload structure for hour {hour_ts}")
        except FetchError as exc:
            last_err = exc

    raise FetchError(f"Failed to fetch GGG snapshot after 4 hour attempts: {last_err}")


def extract_catalog_from_pairs(pairs: list[dict[str, Any]]) -> dict[str, dict[str, str]]:
    """Build {baseItemTypeId: {name, category, iconUrl}} from poe2scout SnapshotPairs."""
    catalog: dict[str, dict[str, str]] = {}
    for pair in pairs:
        if not isinstance(pair, dict):
            continue
        for side in ("CurrencyOne", "CurrencyTwo"):
            entry = pair.get(side)
            if not isinstance(entry, dict):
                continue
            item_id = entry.get("BaseItemTypeId")
            name = entry.get("Text")
            if not _is_non_empty_str(item_id) or not _is_non_empty_str(name):
                continue
            catalog[item_id] = {
                "name": name.strip(),
                "category": normalize_category(entry.get("CategoryApiId")),
                "iconUrl": sanitize_icon_url(entry.get("IconUrl")),
            }
    return catalog


def _atomic_write_json(target: Path, payload: Any) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    content = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{target.name}.",
        suffix=".tmp",
        dir=str(target.parent),
    )
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, target)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def load_or_fetch_catalog(
    catalog_path: Path,
) -> tuple[dict[str, dict[str, str]], bool]:
    """Fetch fresh poe2scout catalog and update cache; fallback to local cache on error."""
    existing: dict[str, dict[str, str]] = {}
    if catalog_path.is_file():
        try:
            loaded = json.loads(catalog_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                existing = loaded
        except (OSError, json.JSONDecodeError):
            existing = {}

    try:
        pairs = fetch_json(POE2SCOUT_URL, timeout=HTTP_TIMEOUT_SEC)
        if not isinstance(pairs, list) or not pairs:
            raise FetchError("poe2scout returned empty or non-list SnapshotPairs")
        fresh = extract_catalog_from_pairs(pairs)
        if not fresh:
            raise FetchError("poe2scout returned 0 valid catalog entries")
        merged = dict(existing)
        merged.update(fresh)
        # Re-sanitize all entries before writing
        cleaned = {
            k: {
                "name": str(v.get("name", "")).strip(),
                "category": normalize_category(v.get("category")),
                "iconUrl": sanitize_icon_url(v.get("iconUrl")),
            }
            for k, v in sorted(merged.items())
            if _is_non_empty_str(k) and _is_non_empty_str(v.get("name"))
        }
        _atomic_write_json(catalog_path, cleaned)
        return cleaned, False
    except FetchError as exc:
        if existing:
            print(
                f"WARN: poe2scout unavailable ({exc}); using cached catalog {catalog_path.name}",
                file=sys.stderr,
            )
            return existing, True
        raise FetchError(
            f"poe2scout unavailable ({exc}) and no local catalog cache at {catalog_path}"
        ) from exc


def _extract_pair_volumes(market: dict[str, Any]) -> tuple[str, str, float, float] | None:
    pair = market.get("market_pair")
    vol_map = market.get("volume_traded")
    if (
        not isinstance(pair, list)
        or len(pair) != 2
        or not isinstance(vol_map, dict)
    ):
        return None
    a, b = pair[0], pair[1]
    if not isinstance(a, str) or not isinstance(b, str):
        return None
    va = vol_map.get(a, 0)
    vb = vol_map.get(b, 0)
    if not _is_finite_number(va) or not _is_finite_number(vb):
        return None
    return a, b, float(va), float(vb)


def _format_utc_iso(ts: int) -> str:
    return dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_ru_names(ru_names_path: Path | None = None) -> dict[str, str]:
    """Load local static Russian item name dictionary (no network calls)."""
    path = ru_names_path or DEFAULT_RU_NAMES_PATH
    if not path.is_file():
        return {}
    try:
        loaded = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(loaded, dict):
            return {}
        return {
            str(k): str(v).strip()
            for k, v in loaded.items()
            if isinstance(k, str) and isinstance(v, str)
        }
    except (OSError, json.JSONDecodeError):
        return {}


def build_payload(
    markets: list[dict[str, Any]],
    catalog: dict[str, dict[str, str]],
    hour_ts: int,
    generated_at_utc: str | None = None,
    fallback_used: bool = False,
    league: str = LEAGUE_NAME,
    ru_names: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Compute base rates, triangle spreads, flip routes, and liquidExPairs strictly via VWAP."""
    ru_map = ru_names if isinstance(ru_names, dict) else {}
    league_markets = [
        m for m in markets if isinstance(m, dict) and m.get("league") == league
    ]
    total_markets = len(league_markets)
    active_markets = 0

    # Base currency pair volumes: (vol_currency1, vol_currency2)
    div_ex: tuple[float, float] | None = None
    div_chaos: tuple[float, float] | None = None
    chaos_ex: tuple[float, float] | None = None

    # Per-item stats: item_id -> {"ex": (item_vol, ex_vol), "div": (item_vol, div_vol), "chaos": (item_vol, chaos_vol)}
    item_markets: dict[str, dict[str, tuple[float, float]]] = {}

    for m in league_markets:
        extracted = _extract_pair_volumes(m)
        if extracted is None:
            continue
        a, b, va, vb = extracted
        if va <= 0 or vb <= 0:
            continue
        active_markets += 1

        pair_set = {a, b}
        if pair_set == {DIV_ID, EX_ID}:
            div_ex = (va, vb) if a == DIV_ID else (vb, va)
            continue
        if pair_set == {DIV_ID, CHAOS_ID}:
            div_chaos = (va, vb) if a == DIV_ID else (vb, va)
            continue
        if pair_set == {CHAOS_ID, EX_ID}:
            chaos_ex = (va, vb) if a == CHAOS_ID else (vb, va)
            continue

        # Item vs core currency
        if a in CORE_CURRENCIES and b not in CORE_CURRENCIES:
            core_id, core_vol, item_id, item_vol = a, va, b, vb
        elif b in CORE_CURRENCIES and a not in CORE_CURRENCIES:
            core_id, core_vol, item_id, item_vol = b, vb, a, va
        else:
            continue

        leg_key = "div" if core_id == DIV_ID else ("ex" if core_id == EX_ID else "chaos")
        bucket = item_markets.setdefault(item_id, {})
        prev_item_vol, prev_core_vol = bucket.get(leg_key, (0.0, 0.0))
        bucket[leg_key] = (prev_item_vol + item_vol, prev_core_vol + core_vol)

    if div_ex is None or div_chaos is None or chaos_ex is None:
        raise ValueError(
            f"Missing core currency pair(s) in league '{league}': "
            f"div_ex={div_ex is not None}, div_chaos={div_chaos is not None}, chaos_ex={chaos_ex is not None}"
        )

    div_ex_vol_div, div_ex_vol_ex = div_ex
    div_chaos_vol_div, div_chaos_vol_chaos = div_chaos
    chaos_ex_vol_chaos, chaos_ex_vol_ex = chaos_ex

    ex_per_div = div_ex_vol_ex / div_ex_vol_div
    chaos_per_div = div_chaos_vol_chaos / div_chaos_vol_div
    ex_per_chaos = chaos_ex_vol_ex / chaos_ex_vol_chaos

    tri_div_ex_chaos_div = ((ex_per_div / ex_per_chaos / chaos_per_div) - 1.0) * 100.0
    tri_div_chaos_ex_div = ((chaos_per_div * ex_per_chaos / ex_per_div) - 1.0) * 100.0

    rates = {
        "exPerDiv": round(ex_per_div, 2),
        "chaosPerDiv": round(chaos_per_div, 2),
        "exPerChaos": round(ex_per_chaos, 2),
        "divExVolDiv": int(round(div_ex_vol_div)),
        "divChaosVolDiv": int(round(div_chaos_vol_div)),
        "chaosExVolChaos": int(round(chaos_ex_vol_chaos)),
        "triangleDivExChaosDivPct": round(tri_div_ex_chaos_div, 2),
        "triangleDivChaosExDivPct": round(tri_div_chaos_ex_div, 2),
    }

    route_buckets: dict[str, list[dict[str, Any]]] = {
        "ex-to-div": [],
        "chaos-to-div": [],
        "div-to-ex": [],
        "div-to-chaos": [],
    }
    liquid_ex_candidates: list[dict[str, Any]] = []

    for item_id, legs in item_markets.items():
        if item_id in CORE_CURRENCIES:
            continue

        cat_entry = catalog.get(item_id)
        known_in_catalog = isinstance(cat_entry, dict) and _is_non_empty_str(cat_entry.get("name"))
        name = cat_entry["name"].strip() if known_in_catalog else _humanize_fallback_name(item_id)
        name_ru = ru_map.get(item_id, "")
        category = normalize_category(cat_entry.get("category") if known_in_catalog else None)
        category_label = CATEGORY_LABELS[category]
        icon_url = sanitize_icon_url(cat_entry.get("iconUrl") if known_in_catalog else "")

        div_leg = legs.get("div")
        ex_leg = legs.get("ex")
        chaos_leg = legs.get("chaos")

        div_vwap = (div_leg[1] / div_leg[0]) if div_leg else None
        div_vol = div_leg[1] if div_leg else 0.0

        ex_vwap = (ex_leg[1] / ex_leg[0]) if ex_leg else None
        ex_vol = ex_leg[1] if ex_leg else 0.0

        chaos_vwap = (chaos_leg[1] / chaos_leg[0]) if chaos_leg else None
        chaos_vol = chaos_leg[1] if chaos_leg else 0.0

        # Ex <-> Div routes
        if div_vwap is not None and ex_vwap is not None and div_vol >= 10.0 and ex_vol >= 1500.0:
            units_per_div = 1.0 / div_vwap
            gold_intensity = _gold_intensity(units_per_div)
            min_leg_div = min(ex_vol / ex_per_div, div_vol)
            liq_tier = _liquidity_tier(min_leg_div)

            # ex-to-div
            spread_ex_div = ((div_vwap * ex_per_div / ex_vwap) - 1.0) * 100.0
            if 3.0 <= spread_ex_div <= 75.0:
                score = round(spread_ex_div * math.log1p(min_leg_div), 2)
                route_buckets["ex-to-div"].append({
                    "id": f"ex-to-div:{item_id}",
                    "route": "ex-to-div",
                    "baseItemTypeId": item_id,
                    "name": name,
                    "nameRu": name_ru,
                    "category": category,
                    "categoryLabel": category_label,
                    "iconUrl": icon_url,
                    "buyCurrency": "Ex",
                    "sellCurrency": "Div",
                    "buyVwap": _round_vwap(ex_vwap),
                    "sellVwap": _round_vwap(div_vwap),
                    "unitsPerDiv": _round_units_per_div(units_per_div),
                    "goldIntensity": gold_intensity,
                    "spreadPct": round(spread_ex_div, 2),
                    "conservativeSpreadPct": round(spread_ex_div * 0.45, 1),
                    "buyVolPerHour": int(round(ex_vol)),
                    "sellVolPerHour": int(round(div_vol)),
                    "minLegDivEquiv": round(min_leg_div, 1),
                    "liquidityTier": liq_tier,
                    "score": score,
                })

            # div-to-ex
            spread_div_ex = ((ex_vwap / (div_vwap * ex_per_div)) - 1.0) * 100.0
            if 3.0 <= spread_div_ex <= 60.0:
                score = round(spread_div_ex * math.log1p(min_leg_div), 2)
                route_buckets["div-to-ex"].append({
                    "id": f"div-to-ex:{item_id}",
                    "route": "div-to-ex",
                    "baseItemTypeId": item_id,
                    "name": name,
                    "nameRu": name_ru,
                    "category": category,
                    "categoryLabel": category_label,
                    "iconUrl": icon_url,
                    "buyCurrency": "Div",
                    "sellCurrency": "Ex",
                    "buyVwap": _round_vwap(div_vwap),
                    "sellVwap": _round_vwap(ex_vwap),
                    "unitsPerDiv": _round_units_per_div(units_per_div),
                    "goldIntensity": gold_intensity,
                    "spreadPct": round(spread_div_ex, 2),
                    "conservativeSpreadPct": round(spread_div_ex * 0.45, 1),
                    "buyVolPerHour": int(round(div_vol)),
                    "sellVolPerHour": int(round(ex_vol)),
                    "minLegDivEquiv": round(min_leg_div, 1),
                    "liquidityTier": liq_tier,
                    "score": score,
                })

        # Chaos <-> Div routes
        if div_vwap is not None and chaos_vwap is not None and div_vol >= 10.0 and chaos_vol >= 100.0:
            units_per_div = 1.0 / div_vwap
            gold_intensity = _gold_intensity(units_per_div)
            min_leg_div = min(chaos_vol / chaos_per_div, div_vol)
            liq_tier = _liquidity_tier(min_leg_div)

            # chaos-to-div
            spread_ch_div = ((div_vwap * chaos_per_div / chaos_vwap) - 1.0) * 100.0
            if 3.0 <= spread_ch_div <= 75.0:
                score = round(spread_ch_div * math.log1p(min_leg_div), 2)
                route_buckets["chaos-to-div"].append({
                    "id": f"chaos-to-div:{item_id}",
                    "route": "chaos-to-div",
                    "baseItemTypeId": item_id,
                    "name": name,
                    "nameRu": name_ru,
                    "category": category,
                    "categoryLabel": category_label,
                    "iconUrl": icon_url,
                    "buyCurrency": "Chaos",
                    "sellCurrency": "Div",
                    "buyVwap": _round_vwap(chaos_vwap),
                    "sellVwap": _round_vwap(div_vwap),
                    "unitsPerDiv": _round_units_per_div(units_per_div),
                    "goldIntensity": gold_intensity,
                    "spreadPct": round(spread_ch_div, 2),
                    "conservativeSpreadPct": round(spread_ch_div * 0.45, 1),
                    "buyVolPerHour": int(round(chaos_vol)),
                    "sellVolPerHour": int(round(div_vol)),
                    "minLegDivEquiv": round(min_leg_div, 1),
                    "liquidityTier": liq_tier,
                    "score": score,
                })

            # div-to-chaos
            spread_div_ch = ((chaos_vwap / (div_vwap * chaos_per_div)) - 1.0) * 100.0
            if 3.0 <= spread_div_ch <= 60.0:
                score = round(spread_div_ch * math.log1p(min_leg_div), 2)
                route_buckets["div-to-chaos"].append({
                    "id": f"div-to-chaos:{item_id}",
                    "route": "div-to-chaos",
                    "baseItemTypeId": item_id,
                    "name": name,
                    "nameRu": name_ru,
                    "category": category,
                    "categoryLabel": category_label,
                    "iconUrl": icon_url,
                    "buyCurrency": "Div",
                    "sellCurrency": "Chaos",
                    "buyVwap": _round_vwap(div_vwap),
                    "sellVwap": _round_vwap(chaos_vwap),
                    "unitsPerDiv": _round_units_per_div(units_per_div),
                    "goldIntensity": gold_intensity,
                    "spreadPct": round(spread_div_ch, 2),
                    "conservativeSpreadPct": round(spread_div_ch * 0.45, 1),
                    "buyVolPerHour": int(round(div_vol)),
                    "sellVolPerHour": int(round(chaos_vol)),
                    "minLegDivEquiv": round(min_leg_div, 1),
                    "liquidityTier": liq_tier,
                    "score": score,
                })

        # liquidExPairs candidate: known catalog name + exVol >= 5000
        if known_in_catalog and ex_vwap is not None and ex_vol >= 5000.0:
            if div_vwap is not None and div_vol > 0.0:
                units_per_div = 1.0 / div_vwap
                min_leg_div = min(ex_vol / ex_per_div, div_vol)
                ex_to_div_spread = round(((div_vwap * ex_per_div / ex_vwap) - 1.0) * 100.0, 2)
                div_vwap_out: float | None = _round_vwap(div_vwap)
            else:
                units_per_div = ex_per_div / ex_vwap
                min_leg_div = ex_vol / ex_per_div
                ex_to_div_spread = None
                div_vwap_out = None

            liquid_ex_candidates.append({
                "baseItemTypeId": item_id,
                "name": name,
                "nameRu": name_ru,
                "category": category,
                "categoryLabel": category_label,
                "iconUrl": icon_url,
                "exVwap": _round_vwap(ex_vwap),
                "divVwap": div_vwap_out,
                "unitsPerDiv": _round_units_per_div(units_per_div),
                "exVolPerHour": int(round(ex_vol)),
                "divVolPerHour": int(round(div_vol)),
                "goldIntensity": _gold_intensity(units_per_div),
                "liquidityTier": _liquidity_tier(min_leg_div),
                "exToDivSpreadPct": ex_to_div_spread,
            })

    route_limits = {
        "ex-to-div": 60,
        "chaos-to-div": 60,
        "div-to-ex": 30,
        "div-to-chaos": 30,
    }
    flips: list[dict[str, Any]] = []
    for route_name in ("ex-to-div", "chaos-to-div", "div-to-ex", "div-to-chaos"):
        items = sorted(
            route_buckets[route_name],
            key=lambda x: (-x["score"], -x["minLegDivEquiv"], x["baseItemTypeId"]),
        )[: route_limits[route_name]]
        flips.extend(items)

    liquid_ex_pairs = sorted(
        liquid_ex_candidates,
        key=lambda x: (-x["exVolPerHour"], x["baseItemTypeId"]),
    )[:50]

    gen_utc = generated_at_utc or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    return {
        "meta": {
            "schemaVersion": SCHEMA_VERSION,
            "league": league,
            "hourTs": int(hour_ts),
            "hourIsoUtc": _format_utc_iso(int(hour_ts)),
            "generatedAtUtc": gen_utc,
            "sources": list(SOURCES),
            "totalMarkets": total_markets,
            "activeMarkets": active_markets,
            "fallbackUsed": bool(fallback_used),
        },
        "rates": rates,
        "categories": list(CATEGORIES),
        "flips": flips,
        "liquidExPairs": liquid_ex_pairs,
    }


def _scan_forbidden_words(node: object, context: str) -> list[str]:
    errors: list[str] = []
    if isinstance(node, str):
        if FORBIDDEN_WORD_RE.search(node):
            errors.append(f"{context}: contains forbidden word")
    elif isinstance(node, dict):
        for k, v in node.items():
            errors.extend(_scan_forbidden_words(v, f"{context}.{k}"))
    elif isinstance(node, list):
        for idx, item in enumerate(node):
            errors.extend(_scan_forbidden_words(item, f"{context}[{idx}]"))
    return errors


def validate_payload(payload: Any) -> list[str]:
    """Validate gold-flips.json structure, values, icon URLs, and forbidden words."""
    if not isinstance(payload, dict):
        return ["root: must be a JSON object"]

    errors: list[str] = []
    errors.extend(_scan_forbidden_words(payload, "root"))

    # meta
    meta = payload.get("meta")
    if not isinstance(meta, dict):
        errors.append("meta: must be an object")
    else:
        if meta.get("schemaVersion") != SCHEMA_VERSION:
            errors.append(f"meta.schemaVersion: expected '{SCHEMA_VERSION}', got {meta.get('schemaVersion')!r}")
        for sf in ("league", "hourIsoUtc", "generatedAtUtc"):
            if not _is_non_empty_str(meta.get(sf)):
                errors.append(f"meta.{sf}: must be a non-empty string")
        if not isinstance(meta.get("hourTs"), int) or isinstance(meta.get("hourTs"), bool) or meta["hourTs"] <= 0:
            errors.append("meta.hourTs: must be a positive integer")
        if not isinstance(meta.get("sources"), list) or not meta["sources"]:
            errors.append("meta.sources: must be a non-empty list")
        for nf in ("totalMarkets", "activeMarkets"):
            v = meta.get(nf)
            if not isinstance(v, int) or isinstance(v, bool) or v < 0:
                errors.append(f"meta.{nf}: must be a non-negative integer")
        if not isinstance(meta.get("fallbackUsed"), bool):
            errors.append("meta.fallbackUsed: must be a boolean")

    # rates
    rates = payload.get("rates")
    if not isinstance(rates, dict):
        errors.append("rates: must be an object")
    else:
        for pos_f in ("exPerDiv", "chaosPerDiv", "exPerChaos"):
            v = rates.get(pos_f)
            if not _is_finite_number(v) or v <= 0:
                errors.append(f"rates.{pos_f}: must be a positive finite number")
        for vol_f in ("divExVolDiv", "divChaosVolDiv", "chaosExVolChaos"):
            v = rates.get(vol_f)
            if not isinstance(v, int) or isinstance(v, bool) or v < 0:
                errors.append(f"rates.{vol_f}: must be a non-negative integer")
        for tri_f in ("triangleDivExChaosDivPct", "triangleDivChaosExDivPct"):
            v = rates.get(tri_f)
            if not _is_finite_number(v):
                errors.append(f"rates.{tri_f}: must be a finite number")

    # categories
    categories = payload.get("categories")
    if not isinstance(categories, list) or len(categories) != len(CATEGORIES):
        errors.append(f"categories: must contain {len(CATEGORIES)} items")
    else:
        cat_ids = [c.get("id") for c in categories if isinstance(c, dict)]
        if cat_ids != [c["id"] for c in CATEGORIES]:
            errors.append("categories: IDs do not match canonical order")

    # flips
    flips = payload.get("flips")
    if not isinstance(flips, list):
        errors.append("flips: must be a list")
    else:
        seen_ids: set[str] = set()
        for idx, fl in enumerate(flips):
            ctx = f"flips[{idx}]"
            if not isinstance(fl, dict):
                errors.append(f"{ctx}: must be an object")
                continue
            fid = fl.get("id")
            if not _is_non_empty_str(fid):
                errors.append(f"{ctx}.id: must be a non-empty string")
            elif fid in seen_ids:
                errors.append(f"{ctx}.id: duplicate '{fid}'")
            else:
                seen_ids.add(fid)

            if fl.get("route") not in VALID_ROUTES:
                errors.append(f"{ctx}.route: invalid {fl.get('route')!r}")
            for sf in ("baseItemTypeId", "name", "categoryLabel", "buyCurrency", "sellCurrency"):
                if not _is_non_empty_str(fl.get(sf)):
                    errors.append(f"{ctx}.{sf}: must be a non-empty string")
            if "nameRu" in fl and not isinstance(fl.get("nameRu"), str):
                errors.append(f"{ctx}.nameRu: must be a string")
            if fl.get("category") not in VALID_CATEGORY_IDS:
                errors.append(f"{ctx}.category: invalid {fl.get('category')!r}")
            icon_url = fl.get("iconUrl")
            if not isinstance(icon_url, str) or (icon_url and sanitize_icon_url(icon_url) != icon_url):
                errors.append(f"{ctx}.iconUrl: untrusted or invalid URL {icon_url!r}")
            if fl.get("goldIntensity") not in VALID_GOLD_INTENSITY:
                errors.append(f"{ctx}.goldIntensity: invalid {fl.get('goldIntensity')!r}")
            if fl.get("liquidityTier") not in VALID_LIQUIDITY_TIER:
                errors.append(f"{ctx}.liquidityTier: invalid {fl.get('liquidityTier')!r}")
            for num_f in (
                "buyVwap",
                "sellVwap",
                "unitsPerDiv",
                "spreadPct",
                "conservativeSpreadPct",
                "minLegDivEquiv",
                "score",
            ):
                v = fl.get(num_f)
                if not _is_finite_number(v) or v <= 0:
                    errors.append(f"{ctx}.{num_f}: must be a positive finite number")
            for int_f in ("buyVolPerHour", "sellVolPerHour"):
                v = fl.get(int_f)
                if not isinstance(v, int) or isinstance(v, bool) or v <= 0:
                    errors.append(f"{ctx}.{int_f}: must be a positive integer")

    # liquidExPairs
    liquid = payload.get("liquidExPairs")
    if not isinstance(liquid, list):
        errors.append("liquidExPairs: must be a list")
    else:
        for idx, lp in enumerate(liquid):
            ctx = f"liquidExPairs[{idx}]"
            if not isinstance(lp, dict):
                errors.append(f"{ctx}: must be an object")
                continue
            for sf in ("baseItemTypeId", "name", "categoryLabel"):
                if not _is_non_empty_str(lp.get(sf)):
                    errors.append(f"{ctx}.{sf}: must be a non-empty string")
            if "nameRu" in lp and not isinstance(lp.get("nameRu"), str):
                errors.append(f"{ctx}.nameRu: must be a string")
            if lp.get("category") not in VALID_CATEGORY_IDS:
                errors.append(f"{ctx}.category: invalid {lp.get('category')!r}")
            icon_url = lp.get("iconUrl")
            if not isinstance(icon_url, str) or (icon_url and sanitize_icon_url(icon_url) != icon_url):
                errors.append(f"{ctx}.iconUrl: untrusted or invalid URL {icon_url!r}")
            if lp.get("goldIntensity") not in VALID_GOLD_INTENSITY:
                errors.append(f"{ctx}.goldIntensity: invalid {lp.get('goldIntensity')!r}")
            if lp.get("liquidityTier") not in VALID_LIQUIDITY_TIER:
                errors.append(f"{ctx}.liquidityTier: invalid {lp.get('liquidityTier')!r}")
            for pos_f in ("exVwap", "unitsPerDiv"):
                v = lp.get(pos_f)
                if not _is_finite_number(v) or v <= 0:
                    errors.append(f"{ctx}.{pos_f}: must be a positive finite number")
            div_vwap = lp.get("divVwap")
            if div_vwap is not None and (not _is_finite_number(div_vwap) or div_vwap <= 0):
                errors.append(f"{ctx}.divVwap: must be null or positive finite number")
            spread = lp.get("exToDivSpreadPct")
            if spread is not None and not _is_finite_number(spread):
                errors.append(f"{ctx}.exToDivSpreadPct: must be null or finite number")
            if not isinstance(lp.get("exVolPerHour"), int) or lp["exVolPerHour"] <= 0:
                errors.append(f"{ctx}.exVolPerHour: must be a positive integer")
            if not isinstance(lp.get("divVolPerHour"), int) or lp["divVolPerHour"] < 0:
                errors.append(f"{ctx}.divVolPerHour: must be a non-negative integer")

    return errors


def run_fetch(
    output_path: Path,
    catalog_path: Path,
    best_effort: bool = False,
    ru_names_path: Path | None = None,
) -> int:
    """Fetch fresh data, validate, and atomically write gold-flips.json."""
    try:
        hour_ts, ggg_data = fetch_ggg_snapshot()
        catalog, fallback_used = load_or_fetch_catalog(catalog_path)
        ru_names = load_ru_names(ru_names_path)
        payload = build_payload(
            markets=ggg_data["markets"],
            catalog=catalog,
            hour_ts=hour_ts,
            fallback_used=fallback_used,
            ru_names=ru_names,
        )
        errors = validate_payload(payload)
        if errors:
            raise FetchError("Generated payload failed validation:\n" + "\n".join(errors[:20]))
        _atomic_write_json(output_path, payload)
    except (FetchError, ValueError, OSError) as exc:
        if best_effort:
            print(
                f"WARN: --best-effort active; keeping existing {output_path.name} ({exc})",
                file=sys.stderr,
            )
            return 0
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    counts: dict[str, int] = {r: 0 for r in ("ex-to-div", "chaos-to-div", "div-to-ex", "div-to-chaos")}
    for fl in payload["flips"]:
        counts[fl["route"]] += 1
    print(
        f"BUILT: {output_path.name} hourTs={payload['meta']['hourTs']} "
        f"({payload['meta']['hourIsoUtc']}) "
        f"ex-to-div={counts['ex-to-div']} chaos-to-div={counts['chaos-to-div']} "
        f"div-to-ex={counts['div-to-ex']} div-to-chaos={counts['div-to-chaos']} "
        f"liquidExPairs={len(payload['liquidExPairs'])} fallbackUsed={payload['meta']['fallbackUsed']}"
    )
    return 0


def run_check(output_path: Path) -> int:
    """Validate an existing gold-flips.json file."""
    if not output_path.is_file():
        print(f"FAIL: file not found: {output_path}", file=sys.stderr)
        return 1
    try:
        payload = json.loads(output_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"FAIL: cannot parse {output_path}: {exc}", file=sys.stderr)
        return 1

    errors = validate_payload(payload)
    if errors:
        print(f"FAIL: {len(errors)} validation error(s) in {output_path.name}:", file=sys.stderr)
        for err in errors[:30]:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"PASS: {output_path.name} hourTs={payload['meta']['hourTs']} "
        f"flips={len(payload['flips'])} liquidExPairs={len(payload['liquidExPairs'])}"
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build and validate data/gold-flips.json from GGG Currency Exchange + poe2scout."
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--fetch",
        action="store_true",
        help="Fetch latest hourly GGG snapshot + poe2scout catalog and write gold-flips.json.",
    )
    mode.add_argument(
        "--check",
        action="store_true",
        help="Validate existing gold-flips.json against schema and invariants.",
    )
    parser.add_argument(
        "--best-effort",
        action="store_true",
        help="With --fetch: on network/upstream error, keep existing gold-flips.json and exit 0.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT_PATH,
        help="Path to gold-flips.json (default: data/gold-flips.json).",
    )
    parser.add_argument(
        "--catalog",
        type=Path,
        default=DEFAULT_CATALOG_PATH,
        help="Path to exchange-catalog.json cache (default: data/exchange-catalog.json).",
    )
    parser.add_argument(
        "--ru-names",
        type=Path,
        default=DEFAULT_RU_NAMES_PATH,
        help="Path to local exchange-ru-names.json cache (default: data/exchange-ru-names.json).",
    )
    args = parser.parse_args(argv)

    if args.fetch:
        return run_fetch(args.output, args.catalog, best_effort=args.best_effort, ru_names_path=args.ru_names)
    return run_check(args.output)


if __name__ == "__main__":
    sys.exit(main())
