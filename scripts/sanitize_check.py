#!/usr/bin/env python3
"""
Sanitization & privacy leak checker for poe2-field-guide.
Scans all .html, .js, .css, .json (excluding base64 iconDataUri), .md, .yml, .py files
for universal secret/path patterns and optional extra local patterns.
Returns exit code 0 only on 0 matches.
"""
import argparse
import json
import re
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent

TEXT_EXTENSIONS = {".html", ".js", ".css", ".json", ".md", ".yml", ".yaml", ".py"}
SKIP_DIRS = {".git", "__pycache__", "node_modules", "scratch", "_site"}

# Universal regex patterns (bracketed first char avoids self-matching this file)
UNIVERSAL_PATTERNS = [
    ("win-user-path", re.compile(r"[C]:[\\/]Users[\\/]", re.IGNORECASE)),
    ("unix-user-path", re.compile(r"/[U]sers/[^/\s\"']+", re.IGNORECASE)),
    ("file-uri", re.compile(r"[f]ile:///", re.IGNORECASE)),
    ("github-token", re.compile(r"[g]h[op]_[A-Za-z0-9]{10,}")),
    ("api-key", re.compile(r"[a]pi_key\s*[:=]", re.IGNORECASE)),
    ("password-assign", re.compile(r"[p]assword\s*=", re.IGNORECASE)),
    ("secret-key", re.compile(r"[s]ecret_key\s*[:=]", re.IGNORECASE)),
    ("internal-cdn", re.compile(r"[g]static\.com/antigravity", re.IGNORECASE)),
]

DATA_URI_RE = re.compile(r"data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+")


def strip_base64_for_scan(text: str, ext: str) -> str:
    if ext == ".json":
        try:
            obj = json.loads(text)

            def scrub(node):
                if isinstance(node, dict):
                    return {
                        k: ("[BASE64_OMITTED]" if k == "iconDataUri" else scrub(v))
                        for k, v in node.items()
                    }
                if isinstance(node, list):
                    return [scrub(x) for x in node]
                return node

            return json.dumps(scrub(obj), ensure_ascii=False)
        except Exception:
            pass
    return DATA_URI_RE.sub("[BASE64_OMITTED]", text)


def load_extra_patterns(extra_file: str | None) -> list[tuple[str, re.Pattern]]:
    if not extra_file:
        return []
    p = Path(extra_file)
    if not p.is_file():
        raise FileNotFoundError(f"Extra patterns file not found: {extra_file}")
    patterns = []
    for raw_line in p.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        patterns.append((f"extra:{line}", re.compile(re.escape(line), re.IGNORECASE)))
    return patterns


def scan_project(extra_patterns: list[tuple[str, re.Pattern]]) -> tuple[list[dict], int]:
    all_patterns = UNIVERSAL_PATTERNS + extra_patterns
    findings = []
    checked = 0

    for path in sorted(PROJECT_ROOT.rglob("*")):
        if path.is_dir():
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(PROJECT_ROOT).parts):
            continue
        if path.suffix.lower() not in TEXT_EXTENSIONS:
            continue

        checked += 1
        raw = path.read_text(encoding="utf-8", errors="replace")
        cleaned = strip_base64_for_scan(raw, path.suffix.lower())

        for label, rx in all_patterns:
            if rx.search(cleaned):
                lines = []
                for idx, line in enumerate(raw.splitlines(), start=1):
                    line_clean = DATA_URI_RE.sub("[BASE64_OMITTED]", line)
                    if rx.search(line_clean):
                        lines.append(idx)
                findings.append({
                    "file": str(path.relative_to(PROJECT_ROOT)).replace("\\", "/"),
                    "pattern": label,
                    "lines": lines[:10],
                })
    return findings, checked


def main() -> int:
    parser = argparse.ArgumentParser(description="Scan poe2-field-guide for leaked paths or secrets.")
    parser.add_argument(
        "--extra-patterns-file",
        default=None,
        help="Optional path to a local newline-separated file of extra literals to forbid (kept outside repo).",
    )
    args = parser.parse_args()

    extra = load_extra_patterns(args.extra_patterns_file)
    findings, checked = scan_project(extra)

    if findings:
        print(f"FAIL: {len(findings)} forbidden match(es) found across {checked} checked files:")
        for f in findings:
            print(f"  - {f['file']} (lines {f['lines']}): matched '{f['pattern']}'")
        return 1
    print(f"PASS: 0 forbidden matches across {checked} checked files.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
