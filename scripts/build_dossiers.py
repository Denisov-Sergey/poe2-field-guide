#!/usr/bin/env python3
"""
Validator and deterministic builder for data/dossiers.json (v2) from
data/dossiers/*.json shards and data/id-cheatsheet.json.

Uses Python 3 standard library only.
"""
import argparse
import json
import os
import re
import sys
import tempfile
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DOSSIERS_DIR = PROJECT_ROOT / "data" / "dossiers"
DEFAULT_CHEATSHEET_PATH = PROJECT_ROOT / "data" / "id-cheatsheet.json"
DEFAULT_OUTPUT_PATH = PROJECT_ROOT / "data" / "dossiers.json"
DEFAULT_ICONS_DIR = PROJECT_ROOT / "assets" / "icons"
DEFAULT_CRAFTING_JSON = PROJECT_ROOT / "data" / "crafting.json"

SCHEMA_VERSION = "2.0"
DEFAULT_LEAGUE = "Conquerors of Wraeclast"
DEFAULT_PATCH = "1.0.1.1"
DEFAULT_SNAPSHOT_DATE = "2026-12-31"

FORBIDDEN_ICONS: set[str] = {
    "auric-gold.png",
    "omen-of-sinistral-exaltation.png",
    "omen-of-the-liege.png",
}

CATEGORIES: list[dict[str, str]] = [
    {"id": "jewels", "label": "Самоцветы"},
    {"id": "gloves", "label": "Перчатки"},
    {"id": "boots", "label": "Ботинки"},
    {"id": "rings", "label": "Кольца"},
    {"id": "amulets", "label": "Амулеты"},
    {"id": "weapons", "label": "Оружие 2H"},
    {"id": "offhand-sceptres", "label": "Фокусы и Скипетры"},
    {"id": "atlas-other", "label": "Таблички, Шлемы и Флип"},
]

BUDGET_TIERS: list[dict[str, str]] = [
    {"id": "low", "label": "До 15 Div"},
    {"id": "mid", "label": "30–70 Div"},
    {"id": "high", "label": "120+ Div"},
]

STATUSES: list[dict[str, str]] = [
    {"id": "active", "label": "Рабочий"},
    {"id": "caution", "label": "Осторожно / дисперсия"},
    {"id": "hypothesis", "label": "Гипотеза"},
]

VALID_CATEGORIES = {c["id"] for c in CATEGORIES}
VALID_BUDGET_TIERS = {b["id"] for b in BUDGET_TIERS}
VALID_STATUSES = {s["id"] for s in STATUSES}
VALID_MOD_SLOTS = {"prefix", "suffix", "implicit", "corrupted"}
VALID_MOD_TIERS = {"S", "A", "B", "trap"}
VALID_TOOLTIP_RARITIES = {"magic", "rare", "unique"}
VALID_TOOLTIP_MOD_KINDS = {"implicit", "fractured", "explicit", "crafted", "corrupted"}
VALID_OUTCOME_TONES = {"good", "mid", "stop"}

DOSSIER_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,48}$")
ICON_PATH_RE = re.compile(r"^\./assets/icons/([a-z0-9][a-z0-9._-]*\.png)$")
FORBIDDEN_WORD_RE = re.compile(r"джекпот", re.IGNORECASE)


def _is_non_empty_str(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _is_positive_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 1


def _validate_icon(
    icon: object,
    icons_dir: Path,
    forbidden_icons: set[str],
    context: str,
) -> list[str]:
    if not isinstance(icon, str):
        return [f"{context}: icon must be a string, got {type(icon).__name__}"]
    match = ICON_PATH_RE.match(icon)
    if not match:
        return [
            f"{context}: icon '{icon}' must match './assets/icons/<name>.png'"
        ]
    filename = match.group(1)
    if ".." in filename:
        return [f"{context}: icon '{icon}' must not contain '..'"]
    if filename in forbidden_icons:
        return [f"{context}: icon '{filename}' is forbidden"]
    icon_file = icons_dir / filename
    if not icon_file.is_file():
        return [f"{context}: icon file '{filename}' does not exist in icons directory"]
    return []


def _scan_forbidden_words(node: object, context: str) -> list[str]:
    errors: list[str] = []
    if isinstance(node, str):
        if FORBIDDEN_WORD_RE.search(node):
            errors.append(
                f"{context}: contains forbidden word 'джекпот'"
            )
    elif isinstance(node, dict):
        for key, value in node.items():
            errors.extend(_scan_forbidden_words(value, f"{context}.{key}"))
    elif isinstance(node, list):
        for idx, item in enumerate(node):
            errors.extend(_scan_forbidden_words(item, f"{context}[{idx}]"))
    return errors


def validate_dossier(
    dossier: dict,
    icons_dir: Path,
    forbidden_icons: set[str] = FORBIDDEN_ICONS,
) -> list[str]:
    """Validate a single Dossier object against v2 contract rules."""
    if not isinstance(dossier, dict):
        return [f"dossier <non-dict>: expected object, got {type(dossier).__name__}"]

    raw_id = dossier.get("id")
    did = raw_id if _is_non_empty_str(raw_id) else "<unknown>"
    prefix = f"dossier '{did}'"
    errors: list[str] = []

    if not isinstance(raw_id, str) or not DOSSIER_ID_RE.match(raw_id):
        errors.append(f"{prefix}: id '{raw_id}' must match {DOSSIER_ID_RE.pattern}")

    # legacyIds
    legacy_ids = dossier.get("legacyIds")
    if not isinstance(legacy_ids, list):
        errors.append(f"{prefix}: 'legacyIds' must be a list of strings")
    else:
        seen_legacy: set[str] = set()
        for idx, lid in enumerate(legacy_ids):
            if not _is_non_empty_str(lid):
                errors.append(f"{prefix}: 'legacyIds[{idx}]' must be a non-empty string")
            else:
                if lid == raw_id:
                    errors.append(f"{prefix}: legacyId '{lid}' must not duplicate dossier.id")
                if lid in seen_legacy:
                    errors.append(f"{prefix}: duplicate legacyId '{lid}' within dossier")
                seen_legacy.add(lid)

    for field in (
        "title",
        "titleEn",
        "budgetLabel",
        "summary",
        "evergreenNote",
        "leaguePriceNote",
    ):
        if not _is_non_empty_str(dossier.get(field)):
            errors.append(f"{prefix}: '{field}' must be a non-empty string")

    category = dossier.get("category")
    if category not in VALID_CATEGORIES:
        errors.append(
            f"{prefix}: invalid category '{category}' (allowed: {sorted(VALID_CATEGORIES)})"
        )

    budget_tier = dossier.get("budgetTier")
    if budget_tier not in VALID_BUDGET_TIERS:
        errors.append(
            f"{prefix}: invalid budgetTier '{budget_tier}' (allowed: {sorted(VALID_BUDGET_TIERS)})"
        )

    status = dossier.get("status")
    if status not in VALID_STATUSES:
        errors.append(
            f"{prefix}: invalid status '{status}' (allowed: {sorted(VALID_STATUSES)})"
        )

    errors.extend(_validate_icon(dossier.get("icon"), icons_dir, forbidden_icons, prefix))

    for list_field in ("searchTags", "sources"):
        val = dossier.get(list_field)
        if not isinstance(val, list) or len(val) == 0:
            errors.append(f"{prefix}: '{list_field}' must be a non-empty list of strings")
        else:
            for idx, item in enumerate(val):
                if not _is_non_empty_str(item):
                    errors.append(
                        f"{prefix}: '{list_field}[{idx}]' must be a non-empty string"
                    )

    if "evLink" not in dossier:
        errors.append(f"{prefix}: missing required field 'evLink' (str or null)")
    else:
        ev_link = dossier.get("evLink")
        if ev_link is not None and not _is_non_empty_str(ev_link):
            errors.append(f"{prefix}: 'evLink' must be null or a non-empty string")

    # bases
    bases = dossier.get("bases")
    if not isinstance(bases, dict):
        errors.append(f"{prefix}: 'bases' must be an object")
    else:
        cards = bases.get("cards")
        if not isinstance(cards, list) or len(cards) == 0:
            errors.append(f"{prefix}: 'bases.cards' must be a non-empty list")
        else:
            for idx, card in enumerate(cards):
                c_ctx = f"{prefix} bases.cards[{idx}]"
                if not isinstance(card, dict):
                    errors.append(f"{c_ctx}: must be an object")
                    continue
                for cf in ("label", "value", "note"):
                    if not _is_non_empty_str(card.get(cf)):
                        errors.append(f"{c_ctx}: '{cf}' must be a non-empty string")

        if "recycleCallout" not in bases:
            errors.append(f"{prefix}: missing required field 'bases.recycleCallout' (object or null)")
        else:
            rc = bases.get("recycleCallout")
            if rc is not None:
                rc_ctx = f"{prefix} bases.recycleCallout"
                if not isinstance(rc, dict):
                    errors.append(f"{rc_ctx}: must be an object or null")
                else:
                    for rf in ("title", "text"):
                        if not _is_non_empty_str(rc.get(rf)):
                            errors.append(f"{rc_ctx}: '{rf}' must be a non-empty string")
                    rc_icons = rc.get("icons")
                    if not isinstance(rc_icons, list):
                        errors.append(f"{rc_ctx}: 'icons' must be a list")
                    else:
                        for i_idx, ic in enumerate(rc_icons):
                            errors.extend(
                                _validate_icon(
                                    ic, icons_dir, forbidden_icons, f"{rc_ctx}.icons[{i_idx}]"
                                )
                            )

    # subTabs (optional, default [])
    sub_tab_ids: set[str] = set()
    sub_tabs = dossier.get("subTabs", [])
    if not isinstance(sub_tabs, list):
        errors.append(f"{prefix}: 'subTabs' must be a list")
    else:
        for idx, tab in enumerate(sub_tabs):
            t_ctx = f"{prefix} subTabs[{idx}]"
            if not isinstance(tab, dict):
                errors.append(f"{t_ctx}: must be an object")
                continue
            tid = tab.get("id")
            if not _is_non_empty_str(tid):
                errors.append(f"{t_ctx}: 'id' must be a non-empty string")
            elif tid in sub_tab_ids:
                errors.append(f"{t_ctx}: duplicate subTab.id '{tid}'")
            else:
                sub_tab_ids.add(tid)
            for tf in ("label", "summary"):
                if not _is_non_empty_str(tab.get(tf)):
                    errors.append(f"{t_ctx}: '{tf}' must be a non-empty string")
            errors.extend(_validate_icon(tab.get("icon"), icons_dir, forbidden_icons, t_ctx))

    # mods
    mods = dossier.get("mods")
    if not isinstance(mods, list) or len(mods) == 0:
        errors.append(f"{prefix}: 'mods' must be a non-empty list")
    else:
        for idx, mod in enumerate(mods):
            m_ctx = f"{prefix} mods[{idx}]"
            if not isinstance(mod, dict):
                errors.append(f"{m_ctx}: must be an object")
                continue
            if "subTab" not in mod:
                errors.append(f"{m_ctx}: missing required field 'subTab' (str or null)")
            else:
                st = mod.get("subTab")
                if st is not None:
                    if not _is_non_empty_str(st):
                        errors.append(f"{m_ctx}: 'subTab' must be null or a non-empty string")
                    elif st not in sub_tab_ids:
                        errors.append(f"{m_ctx}: subTab '{st}' not found in dossier.subTabs")

            slot = mod.get("slot")
            if slot not in VALID_MOD_SLOTS:
                errors.append(
                    f"{m_ctx}: invalid slot '{slot}' (allowed: {sorted(VALID_MOD_SLOTS)})"
                )
            tier = mod.get("tier")
            if tier not in VALID_MOD_TIERS:
                errors.append(
                    f"{m_ctx}: invalid tier '{tier}' (allowed: {sorted(VALID_MOD_TIERS)})"
                )
            for mf in ("en", "ru", "who"):
                if not _is_non_empty_str(mod.get(mf)):
                    errors.append(f"{m_ctx}: '{mf}' must be a non-empty string")
            if "ilvl" not in mod:
                errors.append(f"{m_ctx}: missing required field 'ilvl' (str or null)")
            else:
                ilvl = mod.get("ilvl")
                if ilvl is not None and not _is_non_empty_str(ilvl):
                    errors.append(f"{m_ctx}: 'ilvl' must be null or a non-empty string")

    # traps
    traps = dossier.get("traps")
    if not isinstance(traps, list):
        errors.append(f"{prefix}: 'traps' must be a list")
    else:
        for idx, trap in enumerate(traps):
            tr_ctx = f"{prefix} traps[{idx}]"
            if not isinstance(trap, dict):
                errors.append(f"{tr_ctx}: must be an object")
                continue
            for tf in ("en", "ru", "reason"):
                if not _is_non_empty_str(trap.get(tf)):
                    errors.append(f"{tr_ctx}: '{tf}' must be a non-empty string")

    # tooltips (>= 1)
    tooltips = dossier.get("tooltips")
    if not isinstance(tooltips, list) or len(tooltips) < 1:
        errors.append(f"{prefix}: 'tooltips' must be a non-empty list (>= 1)")
    else:
        for idx, tt in enumerate(tooltips):
            tt_ctx = f"{prefix} tooltips[{idx}]"
            if not isinstance(tt, dict):
                errors.append(f"{tt_ctx}: must be an object")
                continue
            if "subTab" not in tt:
                errors.append(f"{tt_ctx}: missing required field 'subTab' (str or null)")
            else:
                st = tt.get("subTab")
                if st is not None:
                    if not _is_non_empty_str(st):
                        errors.append(f"{tt_ctx}: 'subTab' must be null or a non-empty string")
                    elif st not in sub_tab_ids:
                        errors.append(f"{tt_ctx}: subTab '{st}' not found in dossier.subTabs")

            rarity = tt.get("rarity")
            if rarity not in VALID_TOOLTIP_RARITIES:
                errors.append(
                    f"{tt_ctx}: invalid rarity '{rarity}' (allowed: {sorted(VALID_TOOLTIP_RARITIES)})"
                )
            for tf in ("name", "base", "badge", "priceHint"):
                if not _is_non_empty_str(tt.get(tf)):
                    errors.append(f"{tt_ctx}: '{tf}' must be a non-empty string")

            tt_mods = tt.get("mods")
            if not isinstance(tt_mods, list) or len(tt_mods) < 1:
                errors.append(f"{tt_ctx}: 'mods' must be a non-empty list")
            else:
                for m_idx, tm in enumerate(tt_mods):
                    tm_ctx = f"{tt_ctx}.mods[{m_idx}]"
                    if not isinstance(tm, dict):
                        errors.append(f"{tm_ctx}: must be an object")
                        continue
                    for mf in ("en", "ru"):
                        if not _is_non_empty_str(tm.get(mf)):
                            errors.append(f"{tm_ctx}: '{mf}' must be a non-empty string")
                    kind = tm.get("kind")
                    if kind not in VALID_TOOLTIP_MOD_KINDS:
                        errors.append(
                            f"{tm_ctx}: invalid kind '{kind}' (allowed: {sorted(VALID_TOOLTIP_MOD_KINDS)})"
                        )

    # paths (>= 1)
    paths = dossier.get("paths")
    if not isinstance(paths, list) or len(paths) < 1:
        errors.append(f"{prefix}: 'paths' must be a non-empty list (>= 1)")
    else:
        seen_path_ids: set[str] = set()
        for idx, path in enumerate(paths):
            p_ctx = f"{prefix} paths[{idx}]"
            if not isinstance(path, dict):
                errors.append(f"{p_ctx}: must be an object")
                continue
            pid = path.get("id")
            if not _is_non_empty_str(pid):
                errors.append(f"{p_ctx}: 'id' must be a non-empty string")
            elif pid in seen_path_ids:
                errors.append(f"{p_ctx}: duplicate path.id '{pid}'")
            else:
                seen_path_ids.add(pid)
                p_ctx = f"{prefix} path '{pid}'"

            for pf in ("title", "budgetLabel", "summary"):
                if not _is_non_empty_str(path.get(pf)):
                    errors.append(f"{p_ctx}: '{pf}' must be a non-empty string")

            p_status = path.get("status")
            if p_status not in VALID_STATUSES:
                errors.append(
                    f"{p_ctx}: invalid status '{p_status}' (allowed: {sorted(VALID_STATUSES)})"
                )

            metrics = path.get("metrics")
            if not isinstance(metrics, list):
                errors.append(f"{p_ctx}: 'metrics' must be a list")
            else:
                for m_idx, metric in enumerate(metrics):
                    m_ctx = f"{p_ctx} metrics[{m_idx}]"
                    if not isinstance(metric, dict):
                        errors.append(f"{m_ctx}: must be an object")
                        continue
                    for mf in ("label", "value"):
                        if not _is_non_empty_str(metric.get(mf)):
                            errors.append(f"{m_ctx}: '{mf}' must be a non-empty string")

            steps = path.get("steps")
            if not isinstance(steps, list) or len(steps) < 1:
                errors.append(f"{p_ctx}: 'steps' must be a non-empty list")
            else:
                for s_idx, step in enumerate(steps):
                    s_ctx = f"{p_ctx} steps[{s_idx}]"
                    if not isinstance(step, dict):
                        errors.append(f"{s_ctx}: must be an object")
                        continue
                    if not _is_positive_int(step.get("num")):
                        errors.append(f"{s_ctx}: 'num' must be a positive integer")
                    for sf in ("title", "action"):
                        if not _is_non_empty_str(step.get(sf)):
                            errors.append(f"{s_ctx}: '{sf}' must be a non-empty string")
                    if not isinstance(step.get("costLabel"), str):
                        errors.append(f"{s_ctx}: 'costLabel' must be a string")
                    errors.extend(
                        _validate_icon(step.get("icon"), icons_dir, forbidden_icons, s_ctx)
                    )

            outcomes = path.get("outcomes")
            if not isinstance(outcomes, list) or len(outcomes) < 1:
                errors.append(f"{p_ctx}: 'outcomes' must be a non-empty list")
            else:
                for o_idx, outcome in enumerate(outcomes):
                    o_ctx = f"{p_ctx} outcomes[{o_idx}]"
                    if not isinstance(outcome, dict):
                        errors.append(f"{o_ctx}: must be an object")
                        continue
                    tone = outcome.get("tone")
                    if tone not in VALID_OUTCOME_TONES:
                        errors.append(
                            f"{o_ctx}: invalid tone '{tone}' (allowed: {sorted(VALID_OUTCOME_TONES)})"
                        )
                    for of in ("label", "text"):
                        if not _is_non_empty_str(outcome.get(of)):
                            errors.append(f"{o_ctx}: '{of}' must be a non-empty string")

    # farmingSources (>= 1)
    farming = dossier.get("farmingSources")
    if not isinstance(farming, list) or len(farming) < 1:
        errors.append(f"{prefix}: 'farmingSources' must be a non-empty list (>= 1)")
    else:
        for idx, fs in enumerate(farming):
            fs_ctx = f"{prefix} farmingSources[{idx}]"
            if not isinstance(fs, dict):
                errors.append(f"{fs_ctx}: must be an object")
                continue
            errors.extend(_validate_icon(fs.get("icon"), icons_dir, forbidden_icons, fs_ctx))
            for ff in ("en", "ru", "where", "advice"):
                if not _is_non_empty_str(fs.get(ff)):
                    errors.append(f"{fs_ctx}: '{ff}' must be a non-empty string")

    # Forbidden word scan across entire dossier
    errors.extend(_scan_forbidden_words(dossier, prefix))
    return errors


def validate_cheatsheet(
    cheatsheet: dict,
    icons_dir: Path,
    forbidden_icons: set[str] = FORBIDDEN_ICONS,
) -> list[str]:
    """Validate id-cheatsheet.json payload."""
    if not isinstance(cheatsheet, dict):
        return [f"idCheatsheet: expected object, got {type(cheatsheet).__name__}"]

    prefix = "idCheatsheet"
    errors: list[str] = []

    if not _is_non_empty_str(cheatsheet.get("patchNote")):
        errors.append(f"{prefix}: 'patchNote' must be a non-empty string")

    corrections = cheatsheet.get("corrections101")
    if not isinstance(corrections, list) or len(corrections) < 1:
        errors.append(f"{prefix}: 'corrections101' must be a non-empty list")
    else:
        for idx, item in enumerate(corrections):
            c_ctx = f"{prefix}.corrections101[{idx}]"
            if not isinstance(item, dict):
                errors.append(f"{c_ctx}: must be an object")
                continue
            for cf in ("slot", "title", "detail"):
                if not _is_non_empty_str(item.get(cf)):
                    errors.append(f"{c_ctx}: '{cf}' must be a non-empty string")

    slots = cheatsheet.get("evergreenSlots")
    if not isinstance(slots, list) or len(slots) < 1:
        errors.append(f"{prefix}: 'evergreenSlots' must be a non-empty list")
    else:
        for idx, item in enumerate(slots):
            s_ctx = f"{prefix}.evergreenSlots[{idx}]"
            if not isinstance(item, dict):
                errors.append(f"{s_ctx}: must be an object")
                continue
            for sf in ("slot", "slotEn", "levelCap", "flatRule", "redFlags"):
                if not _is_non_empty_str(item.get(sf)):
                    errors.append(f"{s_ctx}: '{sf}' must be a non-empty string")
            errors.extend(_validate_icon(item.get("icon"), icons_dir, forbidden_icons, s_ctx))
            hooks = item.get("hooks")
            if not isinstance(hooks, list) or len(hooks) < 1:
                errors.append(f"{s_ctx}: 'hooks' must be a non-empty list")
            else:
                for h_idx, hook in enumerate(hooks):
                    h_ctx = f"{s_ctx}.hooks[{h_idx}]"
                    if not isinstance(hook, dict):
                        errors.append(f"{h_ctx}: must be an object")
                        continue
                    for hf in ("en", "ru"):
                        if not _is_non_empty_str(hook.get(hf)):
                            errors.append(f"{h_ctx}: '{hf}' must be a non-empty string")

    league_meta = cheatsheet.get("leagueMeta")
    if not isinstance(league_meta, dict):
        errors.append(f"{prefix}: 'leagueMeta' must be an object")
    else:
        lm_ctx = f"{prefix}.leagueMeta"
        if not _is_non_empty_str(league_meta.get("league")):
            errors.append(f"{lm_ctx}: 'league' must be a non-empty string")

        top_builds = league_meta.get("topBuilds")
        if not isinstance(top_builds, list) or len(top_builds) < 1:
            errors.append(f"{lm_ctx}: 'topBuilds' must be a non-empty list")
        else:
            for idx, tb in enumerate(top_builds):
                tb_ctx = f"{lm_ctx}.topBuilds[{idx}]"
                if not isinstance(tb, dict):
                    errors.append(f"{tb_ctx}: must be an object")
                    continue
                for tf in ("name", "demand"):
                    if not _is_non_empty_str(tb.get(tf)):
                        errors.append(f"{tb_ctx}: '{tf}' must be a non-empty string")

        hot_bases = league_meta.get("hotBases")
        if not isinstance(hot_bases, list) or len(hot_bases) < 1:
            errors.append(f"{lm_ctx}: 'hotBases' must be a non-empty list")
        else:
            for idx, hb in enumerate(hot_bases):
                hb_ctx = f"{lm_ctx}.hotBases[{idx}]"
                if not isinstance(hb, dict):
                    errors.append(f"{hb_ctx}: must be an object")
                    continue
                errors.extend(_validate_icon(hb.get("icon"), icons_dir, forbidden_icons, hb_ctx))
                for hf in ("base", "why"):
                    if not _is_non_empty_str(hb.get(hf)):
                        errors.append(f"{hb_ctx}: '{hf}' must be a non-empty string")

        skip_list = league_meta.get("skipList")
        if not isinstance(skip_list, list) or len(skip_list) < 1:
            errors.append(f"{lm_ctx}: 'skipList' must be a non-empty list of strings")
        else:
            for idx, item in enumerate(skip_list):
                if not _is_non_empty_str(item):
                    errors.append(f"{lm_ctx}.skipList[{idx}]: must be a non-empty string")

    errors.extend(_scan_forbidden_words(cheatsheet, prefix))
    return errors


def load_and_validate_shard(
    shard_path: Path,
    icons_dir: Path,
    forbidden_icons: set[str] = FORBIDDEN_ICONS,
) -> tuple[list[dict], list[str]]:
    """Load one dossier shard JSON file and validate all dossiers in it."""
    try:
        raw = shard_path.read_text(encoding="utf-8")
        data = json.loads(raw)
    except OSError as exc:
        return [], [f"shard '{shard_path.name}': cannot read file ({exc})"]
    except json.JSONDecodeError as exc:
        return [], [f"shard '{shard_path.name}': invalid JSON ({exc})"]

    errors: list[str] = []
    if not isinstance(data, dict):
        return [], [f"shard '{shard_path.name}': root must be a JSON object"]

    if not _is_non_empty_str(data.get("shard")):
        errors.append(f"shard '{shard_path.name}': 'shard' must be a non-empty string")

    dossiers = data.get("dossiers")
    if not isinstance(dossiers, list) or len(dossiers) == 0:
        errors.append(
            f"shard '{shard_path.name}': 'dossiers' must be a non-empty list"
        )
        return [], errors

    seen_ids: set[str] = set()
    seen_legacy_ids: set[str] = set()
    valid_dossiers: list[dict] = []
    for idx, dossier in enumerate(dossiers):
        dossier_errors = validate_dossier(dossier, icons_dir, forbidden_icons)
        errors.extend(f"[{shard_path.name}] {e}" for e in dossier_errors)
        if isinstance(dossier, dict):
            did = dossier.get("id")
            if isinstance(did, str) and did:
                if did in seen_ids:
                    errors.append(
                        f"[{shard_path.name}] duplicate dossier.id '{did}' within shard"
                    )
                seen_ids.add(did)
            lids = dossier.get("legacyIds")
            if isinstance(lids, list):
                for lid in lids:
                    if isinstance(lid, str) and lid:
                        if lid in seen_legacy_ids:
                            errors.append(
                                f"[{shard_path.name}] duplicate legacyId '{lid}' within shard"
                            )
                        seen_legacy_ids.add(lid)
            valid_dossiers.append(dossier)
        else:
            errors.append(f"[{shard_path.name}] dossiers[{idx}] is not an object")

    for lid in sorted(seen_legacy_ids & seen_ids):
        errors.append(
            f"[{shard_path.name}] legacyId '{lid}' collides with a dossier.id within shard"
        )

    return valid_dossiers, errors


def load_and_validate_cheatsheet(
    cheatsheet_path: Path,
    icons_dir: Path,
    forbidden_icons: set[str] = FORBIDDEN_ICONS,
) -> tuple[dict | None, list[str]]:
    """Load and validate data/id-cheatsheet.json."""
    try:
        raw = cheatsheet_path.read_text(encoding="utf-8")
        data = json.loads(raw)
    except OSError as exc:
        return None, [f"cheatsheet '{cheatsheet_path.name}': cannot read file ({exc})"]
    except json.JSONDecodeError as exc:
        return None, [f"cheatsheet '{cheatsheet_path.name}': invalid JSON ({exc})"]

    errors = validate_cheatsheet(data, icons_dir, forbidden_icons)
    if errors:
        return None, [f"[{cheatsheet_path.name}] {e}" for e in errors]
    return data, []


def _read_crafting_meta(crafting_json: Path) -> tuple[str, str, str]:
    league = DEFAULT_LEAGUE
    patch = DEFAULT_PATCH
    snapshot_date = DEFAULT_SNAPSHOT_DATE
    if crafting_json.is_file():
        try:
            payload = json.loads(crafting_json.read_text(encoding="utf-8"))
            meta = payload.get("meta", {})
            if isinstance(meta, dict):
                if _is_non_empty_str(meta.get("league")):
                    league = meta["league"]
                if _is_non_empty_str(meta.get("patch")):
                    patch = meta["patch"]
                if _is_non_empty_str(meta.get("snapshotDate")):
                    snapshot_date = meta["snapshotDate"]
        except (OSError, json.JSONDecodeError):
            pass
    return league, patch, snapshot_date


def build_catalog(
    dossiers_dir: Path,
    cheatsheet_path: Path,
    icons_dir: Path,
    crafting_json: Path,
    forbidden_icons: set[str] = FORBIDDEN_ICONS,
) -> tuple[dict | None, list[str]]:
    """Load, validate, and assemble all dossier shards + id-cheatsheet into catalog dict."""
    all_errors: list[str] = []

    if not dossiers_dir.is_dir():
        return None, [f"dossiers directory does not exist: {dossiers_dir}"]

    shard_files = sorted(dossiers_dir.glob("*.json"))
    if not shard_files:
        return None, [f"no shard *.json files found in {dossiers_dir}"]

    all_dossiers: list[dict] = []
    global_ids: dict[str, str] = {}
    global_legacy_ids: dict[str, str] = {}

    for shard_path in shard_files:
        dossiers, errors = load_and_validate_shard(
            shard_path, icons_dir, forbidden_icons
        )
        all_errors.extend(errors)
        for dossier in dossiers:
            did = dossier.get("id")
            if isinstance(did, str) and did:
                if did in global_ids:
                    all_errors.append(
                        f"duplicate dossier.id '{did}' across shards "
                        f"'{global_ids[did]}' and '{shard_path.name}'"
                    )
                else:
                    global_ids[did] = shard_path.name
            all_dossiers.append(dossier)

    # Check global legacyIds uniqueness and collision with dossier.ids
    for dossier in all_dossiers:
        did = dossier.get("id", "<unknown>")
        lids = dossier.get("legacyIds")
        if isinstance(lids, list):
            for lid in lids:
                if not isinstance(lid, str) or not lid:
                    continue
                if lid in global_ids and lid != did:
                    all_errors.append(
                        f"legacyId '{lid}' on dossier '{did}' collides with existing dossier.id '{lid}'"
                    )
                if lid in global_legacy_ids:
                    all_errors.append(
                        f"duplicate legacyId '{lid}' across dossiers "
                        f"'{global_legacy_ids[lid]}' and '{did}'"
                    )
                else:
                    global_legacy_ids[lid] = str(did)

    cheatsheet, cs_errors = load_and_validate_cheatsheet(
        cheatsheet_path, icons_dir, forbidden_icons
    )
    all_errors.extend(cs_errors)

    if all_errors or cheatsheet is None:
        return None, all_errors

    league, patch, snapshot_date = _read_crafting_meta(crafting_json)
    sources = sorted(
        {
            src
            for dossier in all_dossiers
            for src in dossier.get("sources", [])
            if isinstance(src, str)
        }
    )
    path_count = sum(
        len(dossier.get("paths", []))
        for dossier in all_dossiers
        if isinstance(dossier.get("paths"), list)
    )

    catalog = {
        "meta": {
            "schemaVersion": SCHEMA_VERSION,
            "league": league,
            "patch": patch,
            "snapshotDate": snapshot_date,
            "dossierCount": len(all_dossiers),
            "pathCount": path_count,
            "sources": sources,
        },
        "categories": CATEGORIES,
        "budgetTiers": BUDGET_TIERS,
        "statuses": STATUSES,
        "dossiers": all_dossiers,
        "idCheatsheet": cheatsheet,
    }
    return catalog, []


def _format_display_path(path: Path) -> str:
    try:
        return str(path.resolve().relative_to(PROJECT_ROOT)).replace("\\", "/")
    except ValueError:
        return path.name


def _serialize_catalog(catalog: dict) -> str:
    return json.dumps(catalog, ensure_ascii=False, indent=2) + "\n"


def _atomic_write_text(target: Path, content: str) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate dossier shards + id-cheatsheet and build data/dossiers.json."
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--check",
        action="store_true",
        help="Validate shards and cheatsheet and verify data/dossiers.json is up to date without writing.",
    )
    mode.add_argument(
        "--shard",
        type=Path,
        default=None,
        help="Validate a single dossier shard file in isolation.",
    )
    mode.add_argument(
        "--cheatsheet",
        type=Path,
        default=None,
        help="Validate data/id-cheatsheet.json in isolation.",
    )
    parser.add_argument(
        "--dossiers-dir",
        type=Path,
        default=DEFAULT_DOSSIERS_DIR,
        help="Directory containing shard *.json files (default: data/dossiers).",
    )
    parser.add_argument(
        "--cheatsheet-path",
        type=Path,
        default=DEFAULT_CHEATSHEET_PATH,
        help="Path to id-cheatsheet.json (default: data/id-cheatsheet.json).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT_PATH,
        help="Output path for assembled catalog (default: data/dossiers.json).",
    )
    parser.add_argument(
        "--icons-dir",
        type=Path,
        default=DEFAULT_ICONS_DIR,
        help="Directory containing PNG icons (default: assets/icons).",
    )
    parser.add_argument(
        "--crafting-json",
        type=Path,
        default=DEFAULT_CRAFTING_JSON,
        help="Path to data/crafting.json for league/patch metadata.",
    )
    args = parser.parse_args(argv)

    if args.shard is not None:
        dossiers, errors = load_and_validate_shard(
            args.shard, args.icons_dir, FORBIDDEN_ICONS
        )
        if errors:
            for err in errors:
                print(f"ERROR: {err}", file=sys.stderr)
            return 1
        print(f"PASS: {len(dossiers)} dossiers valid")
        return 0

    if args.cheatsheet is not None:
        cheatsheet, errors = load_and_validate_cheatsheet(
            args.cheatsheet, args.icons_dir, FORBIDDEN_ICONS
        )
        if errors or cheatsheet is None:
            for err in errors:
                print(f"ERROR: {err}", file=sys.stderr)
            return 1
        slot_count = len(cheatsheet.get("evergreenSlots", []))
        print(f"PASS: id-cheatsheet valid ({slot_count} evergreenSlots)")
        return 0

    catalog, errors = build_catalog(
        args.dossiers_dir,
        args.cheatsheet_path,
        args.icons_dir,
        args.crafting_json,
        FORBIDDEN_ICONS,
    )
    if errors or catalog is None:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    rendered = _serialize_catalog(catalog)
    display_out = _format_display_path(args.output)
    dossier_count = catalog["meta"]["dossierCount"]
    path_count = catalog["meta"]["pathCount"]

    if args.check:
        if not args.output.is_file():
            print(
                f"ERROR: {display_out} does not exist (run scripts/build_dossiers.py to build)",
                file=sys.stderr,
            )
            return 1
        existing = args.output.read_text(encoding="utf-8")
        if existing != rendered:
            print(
                f"ERROR: {display_out} is out of date with shards in {args.dossiers_dir}",
                file=sys.stderr,
            )
            return 1
        print(
            f"CHECK PASS: {display_out} ({dossier_count} dossiers, {path_count} paths, 0 errors)"
        )
        return 0

    _atomic_write_text(args.output, rendered)
    print(
        f"BUILT: {display_out} ({dossier_count} dossiers, {path_count} paths, 0 errors)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
