#!/usr/bin/env python3
"""
Builds/updates the static Russian item name dictionary data/exchange-ru-names.json
from poe2db.tw/ru for items in data/gold-flips.json and core currencies.

Uses Python 3.11+ standard library only.
NEVER touches pathofexile.com/trade2.
"""
from __future__ import annotations

import concurrent.futures
import html
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CATALOG_PATH = PROJECT_ROOT / "data" / "exchange-catalog.json"
DEFAULT_FLIPS_PATH = PROJECT_ROOT / "data" / "gold-flips.json"
DEFAULT_OUTPUT_PATH = PROJECT_ROOT / "data" / "exchange-ru-names.json"

USER_AGENT = "poe2-field-guide-ru-dict/1.0 (+https://github.com/)"
HTTP_TIMEOUT_SEC = 10
MAX_WORKERS = 6

INDEX_URLS = [
    "https://poe2db.tw/ru/Currency_Exchange",
    "https://poe2db.tw/ru/Stackable_Currency",
    "https://poe2db.tw/ru/Omen",
    "https://poe2db.tw/ru/Essence",
    "https://poe2db.tw/ru/Rune",
    "https://poe2db.tw/ru/Soul_Core",
    "https://poe2db.tw/ru/Map_Fragments",
]

CORE_ITEMS = {
    "Metadata/Items/Currency/CurrencyModValues": "Divine Orb",
    "Metadata/Items/Currency/CurrencyAddModToRare": "Exalted Orb",
    "Metadata/Items/Currency/CurrencyRerollRare": "Chaos Orb",
}

CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")
LEVEL_SUFFIX_RE = re.compile(r"^(.*?)\s*\(Level\s+(\d+)\)\s*$", re.IGNORECASE)
TITLE_SPLIT_RE = re.compile(r"\s+(?:[-–—|]\s+PoE2DB|\|)\s*.*$", re.IGNORECASE)
WHITESPACE_RE = re.compile(r"\s+")


def _clean_text(text: str) -> str:
    return WHITESPACE_RE.sub(" ", html.unescape(text)).strip()


def _has_cyrillic(text: str) -> bool:
    return bool(CYRILLIC_RE.search(text))


def _name_to_slug(name: str) -> str:
    cleaned = name.strip().replace("'", "").replace("\u2019", "")
    cleaned = re.sub(r"\s+", "_", cleaned)
    return cleaned


def _normalize_key(slug: str) -> str:
    return urllib.parse.unquote(slug).strip().lower().replace("%27", "").replace("'", "")


def _fetch_html(url: str, timeout: int = HTTP_TIMEOUT_SEC) -> str | None:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "ru,en;q=0.5",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if getattr(resp, "status", 200) != 200:
                return None
            raw = resp.read()
            return raw.decode("utf-8", errors="replace")
    except (urllib.error.URLError, TimeoutError, OSError):
        return None


class _IndexLinkParser(HTMLParser):
    """Collects /ru/<Slug> -> clean text mappings from poe2db index pages."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._current_slug: str | None = None
        self._buf: list[str] = []
        self.links: dict[str, str] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "a":
            return
        href = ""
        for k, v in attrs:
            if k == "href" and v:
                href = v.strip()
                break
        if href.startswith("/ru/"):
            rest = href[4:]
            if "/" in rest or "#" in rest or "?" in rest or not rest:
                return
            self._current_slug = rest
            self._buf = []

    def handle_data(self, data: str) -> None:
        if self._current_slug is not None:
            self._buf.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "a" and self._current_slug is not None:
            text = _clean_text("".join(self._buf))
            if text and _has_cyrillic(text):
                key = _normalize_key(self._current_slug)
                if key not in self.links:
                    self.links[key] = text
            self._current_slug = None
            self._buf = []


class _ItemPageParser(HTMLParser):
    """Extracts <title> and first <h1> text from a poe2db item page."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._in_title = False
        self._in_h1 = False
        self._title_buf: list[str] = []
        self._h1_buf: list[str] = []
        self.title: str = ""
        self.h1: str = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "title" and not self.title:
            self._in_title = True
            self._title_buf = []
        elif tag == "h1" and not self.h1:
            self._in_h1 = True
            self._h1_buf = []

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_buf.append(data)
        if self._in_h1:
            self._h1_buf.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "title" and self._in_title:
            self._in_title = False
            self.title = _clean_text("".join(self._title_buf))
        elif tag == "h1" and self._in_h1:
            self._in_h1 = False
            self.h1 = _clean_text("".join(self._h1_buf))


def _extract_ru_name_from_page(page_html: str) -> str:
    parser = _ItemPageParser()
    parser.feed(page_html)
    if parser.h1 and _has_cyrillic(parser.h1):
        # Strip trailing badges/EN duplicates if any
        return parser.h1
    if parser.title:
        cleaned = TITLE_SPLIT_RE.sub("", parser.title).strip()
        if cleaned and _has_cyrillic(cleaned):
            return cleaned
    return ""


def _fetch_item_ru_name(en_name: str) -> str:
    slug = _name_to_slug(en_name)
    candidates = [slug]
    # Try URL-quoted variant if special chars exist
    quoted = urllib.parse.quote(slug, safe="_-")
    if quoted != slug:
        candidates.append(quoted)

    for cand in candidates:
        url = f"https://poe2db.tw/ru/{cand}"
        page_html = _fetch_html(url, timeout=HTTP_TIMEOUT_SEC)
        if not page_html:
            continue
        ru_name = _extract_ru_name_from_page(page_html)
        if ru_name:
            return ru_name
    return ""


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


def build_ru_dict(
    catalog_path: Path = DEFAULT_CATALOG_PATH,
    flips_path: Path = DEFAULT_FLIPS_PATH,
    output_path: Path = DEFAULT_OUTPUT_PATH,
) -> dict[str, str]:
    existing: dict[str, str] = {}
    if output_path.is_file():
        try:
            loaded = json.loads(output_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                existing = {
                    k: v.strip()
                    for k, v in loaded.items()
                    if isinstance(k, str) and isinstance(v, str) and _has_cyrillic(v)
                }
        except (OSError, json.JSONDecodeError):
            existing = {}

    # Load active items from gold-flips.json + core currencies
    active_items: dict[str, str] = dict(CORE_ITEMS)
    if flips_path.is_file():
        flips_data = json.loads(flips_path.read_text(encoding="utf-8"))
        for key in ("flips", "liquidExPairs"):
            for entry in flips_data.get(key, []):
                if isinstance(entry, dict):
                    item_id = entry.get("baseItemTypeId")
                    name = entry.get("name")
                    if isinstance(item_id, str) and isinstance(name, str) and item_id and name:
                        active_items.setdefault(item_id, name.strip())

    # 1. Fetch index pages
    index_map: dict[str, str] = {}
    for url in INDEX_URLS:
        page_html = _fetch_html(url, timeout=HTTP_TIMEOUT_SEC)
        if not page_html:
            print(f"WARN: failed to fetch index {url}", file=sys.stderr)
            continue
        parser = _IndexLinkParser()
        parser.feed(page_html)
        for k, v in parser.links.items():
            index_map.setdefault(k, v)
        print(f"INDEX: {url} -> +{len(parser.links)} links (total {len(index_map)})")

    result: dict[str, str] = dict(existing)

    # Helper to split (Level N)
    missing_base_names: set[str] = set()
    item_to_base_and_level: dict[str, tuple[str, str | None]] = {}

    for item_id, en_name in active_items.items():
        if item_id in result:
            continue
        m = LEVEL_SUFFIX_RE.match(en_name)
        if m:
            base_en = m.group(1).strip()
            lvl = m.group(2)
        else:
            base_en = en_name
            lvl = None
        item_to_base_and_level[item_id] = (base_en, lvl)

        slug_key = _normalize_key(_name_to_slug(base_en))
        if slug_key in index_map:
            ru_base = index_map[slug_key]
            result[item_id] = f"{ru_base} (Ур. {lvl})" if lvl else ru_base
        else:
            missing_base_names.add(base_en)

    # 2. Fetch missing individual item pages in parallel
    fetched_bases: dict[str, str] = {}
    if missing_base_names:
        print(f"FETCHING {len(missing_base_names)} missing items directly from poe2db.tw/ru/...")
        with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
            future_map = {
                pool.submit(_fetch_item_ru_name, base_en): base_en
                for base_en in sorted(missing_base_names)
            }
            for fut in concurrent.futures.as_completed(future_map):
                base_en = future_map[fut]
                try:
                    ru_name = fut.result()
                except Exception:
                    ru_name = ""
                if ru_name:
                    fetched_bases[base_en] = ru_name

    for item_id, (base_en, lvl) in item_to_base_and_level.items():
        if item_id in result:
            continue
        ru_base = fetched_bases.get(base_en, "")
        if ru_base:
            result[item_id] = f"{ru_base} (Ур. {lvl})" if lvl else ru_base

    sorted_result = dict(sorted(result.items()))
    _atomic_write_json(output_path, sorted_result)

    covered = sum(1 for item_id in active_items if item_id in sorted_result)
    total = len(active_items)
    pct = (covered / total * 100.0) if total else 0.0
    print(f"SAVED: {output_path.name} entries={len(sorted_result)} active_coverage={covered}/{total} ({pct:.1f}%)")
    return sorted_result


def main() -> int:
    build_ru_dict()
    return 0


if __name__ == "__main__":
    sys.exit(main())
