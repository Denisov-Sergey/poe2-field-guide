#!/usr/bin/env python3
"""
Validator and deterministic builder for data/craft-trees.json from data/trees/*.json shards.

Uses Python 3 standard library only.
"""
import argparse
import collections
import json
import math
import os
import re
import sys
import tempfile
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_TREES_DIR = PROJECT_ROOT / "data" / "trees"
DEFAULT_OUTPUT_PATH = PROJECT_ROOT / "data" / "craft-trees.json"
DEFAULT_ICONS_DIR = PROJECT_ROOT / "assets" / "icons"
DEFAULT_CRAFTING_JSON = PROJECT_ROOT / "data" / "crafting.json"

SCHEMA_VERSION = "1.0"
DEFAULT_LEAGUE = "Conquerors of Wraeclast"
DEFAULT_PATCH = "1.0.1.1"
DEFAULT_SNAPSHOT_DATE = "2026-12-31"

FORBIDDEN_ICONS: set[str] = {
    "auric-gold.png",
    "omen-of-sinistral-exaltation.png",
    "omen-of-the-liege.png",
}

CATEGORIES: list[dict[str, str]] = [
    {"id": "gloves", "label": "Перчатки"},
    {"id": "boots", "label": "Ботинки"},
    {"id": "rings", "label": "Кольца"},
    {"id": "amulets", "label": "Амулеты"},
    {"id": "weapons", "label": "Оружие"},
    {"id": "jewels-offhand", "label": "Самоцветы/Фокусы/Скипетры"},
    {"id": "tablets-prep", "label": "Таблички и Base-Prepping"},
    {"id": "uniques", "label": "Уники"},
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
VALID_STEP_KINDS = {"action", "terminal"}
VALID_VOLATILITIES = {"evergreen", "market"}
VALID_OUTCOME_TONES = {"profit", "salvage", "brick", "neutral"}
VALID_CHOICE_TONES = {"good", "mid", "warn", "brick"}

RECIPE_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,48}$")
ICON_PATH_RE = re.compile(r"^\./assets/icons/([a-z0-9][a-z0-9._-]*\.png)$")


def _is_non_empty_str(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _is_non_negative_number(value: object) -> bool:
    if isinstance(value, bool):
        return False
    if not isinstance(value, (int, float)):
        return False
    return math.isfinite(value) and value >= 0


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


def validate_recipe(
    recipe: dict,
    icons_dir: Path,
    forbidden_icons: set[str],
) -> list[str]:
    """Validate a single Recipe object, including DAG, reachability, and icon checks."""
    if not isinstance(recipe, dict):
        return [f"recipe <non-dict>: expected object, got {type(recipe).__name__}"]

    raw_id = recipe.get("id")
    rid = raw_id if _is_non_empty_str(raw_id) else "<unknown>"
    prefix = f"recipe '{rid}'"
    errors: list[str] = []

    if not isinstance(raw_id, str) or not RECIPE_ID_RE.match(raw_id):
        errors.append(
            f"{prefix}: id '{raw_id}' must match {RECIPE_ID_RE.pattern}"
        )

    for field in (
        "title",
        "titleEn",
        "budgetLabel",
        "summary",
        "evergreenNote",
        "leaguePriceNote",
        "startStepId",
    ):
        if not _is_non_empty_str(recipe.get(field)):
            errors.append(f"{prefix}: '{field}' must be a non-empty string")

    category = recipe.get("category")
    if category not in VALID_CATEGORIES:
        errors.append(
            f"{prefix}: invalid category '{category}' (allowed: {sorted(VALID_CATEGORIES)})"
        )

    budget_tier = recipe.get("budgetTier")
    if budget_tier not in VALID_BUDGET_TIERS:
        errors.append(
            f"{prefix}: invalid budgetTier '{budget_tier}' (allowed: {sorted(VALID_BUDGET_TIERS)})"
        )

    status = recipe.get("status")
    if status not in VALID_STATUSES:
        errors.append(
            f"{prefix}: invalid status '{status}' (allowed: {sorted(VALID_STATUSES)})"
        )

    errors.extend(_validate_icon(recipe.get("icon"), icons_dir, forbidden_icons, prefix))

    for list_field in ("searchTags", "sources"):
        val = recipe.get(list_field)
        if not isinstance(val, list) or len(val) == 0:
            errors.append(f"{prefix}: '{list_field}' must be a non-empty list of strings")
        else:
            for idx, item in enumerate(val):
                if not _is_non_empty_str(item):
                    errors.append(
                        f"{prefix}: '{list_field}[{idx}]' must be a non-empty string"
                    )

    if "evLink" not in recipe:
        errors.append(f"{prefix}: missing required field 'evLink' (str or null)")
    else:
        ev_link = recipe.get("evLink")
        if ev_link is not None and not _is_non_empty_str(ev_link):
            errors.append(f"{prefix}: 'evLink' must be null or a non-empty string")

    steps = recipe.get("steps")
    if not isinstance(steps, list) or len(steps) == 0:
        errors.append(f"{prefix}: 'steps' must be a non-empty list")
        return errors

    step_ids: list[str] = []
    seen_step_ids: set[str] = set()
    adjacency: dict[str, list[str]] = {}
    terminal_count = 0

    for idx, step in enumerate(steps):
        if not isinstance(step, dict):
            errors.append(f"{prefix}: steps[{idx}] must be an object")
            continue

        raw_sid = step.get("id")
        sid = raw_sid if _is_non_empty_str(raw_sid) else f"<step#{idx}>"
        step_ctx = f"{prefix} step '{sid}'"

        if not _is_non_empty_str(raw_sid):
            errors.append(f"{step_ctx}: 'id' must be a non-empty string")
        elif raw_sid in seen_step_ids:
            errors.append(f"{step_ctx}: duplicate step.id '{raw_sid}'")
        else:
            seen_step_ids.add(raw_sid)
            step_ids.append(raw_sid)
            adjacency[raw_sid] = []

        kind = step.get("kind")
        if kind not in VALID_STEP_KINDS:
            errors.append(
                f"{step_ctx}: invalid kind '{kind}' (allowed: {sorted(VALID_STEP_KINDS)})"
            )
        elif kind == "terminal":
            terminal_count += 1

        for s_field in ("title", "instruction"):
            if not _is_non_empty_str(step.get(s_field)):
                errors.append(f"{step_ctx}: '{s_field}' must be a non-empty string")

        errors.extend(
            _validate_icon(step.get("icon"), icons_dir, forbidden_icons, step_ctx)
        )

        if not _is_non_negative_number(step.get("costDiv")):
            errors.append(
                f"{step_ctx}: 'costDiv' must be a non-negative number (not bool)"
            )

        if not isinstance(step.get("costLabel"), str):
            errors.append(f"{step_ctx}: 'costLabel' must be a string")

        volatility = step.get("volatility")
        if volatility not in VALID_VOLATILITIES:
            errors.append(
                f"{step_ctx}: invalid volatility '{volatility}' (allowed: {sorted(VALID_VOLATILITIES)})"
            )

        if "warning" not in step:
            errors.append(f"{step_ctx}: missing required field 'warning' (str or null)")
        else:
            warning = step.get("warning")
            if warning is not None and not isinstance(warning, str):
                errors.append(f"{step_ctx}: 'warning' must be null or string")

        outcome_tone = step.get("outcomeTone")
        if outcome_tone not in VALID_OUTCOME_TONES:
            errors.append(
                f"{step_ctx}: invalid outcomeTone '{outcome_tone}' (allowed: {sorted(VALID_OUTCOME_TONES)})"
            )

        choices = step.get("choices")
        if not isinstance(choices, list):
            errors.append(f"{step_ctx}: 'choices' must be a list")
            continue

        if kind == "action" and len(choices) < 1:
            errors.append(f"{step_ctx}: action step must have at least 1 choice")
        elif kind == "terminal" and len(choices) != 0:
            errors.append(
                f"{step_ctx}: terminal step must have 0 choices, got {len(choices)}"
            )

        for c_idx, choice in enumerate(choices):
            choice_ctx = f"{step_ctx} choice[{c_idx}]"
            if not isinstance(choice, dict):
                errors.append(f"{choice_ctx}: must be an object")
                continue
            if not _is_non_empty_str(choice.get("label")):
                errors.append(f"{choice_ctx}: 'label' must be a non-empty string")
            tone = choice.get("tone")
            if tone not in VALID_CHOICE_TONES:
                errors.append(
                    f"{choice_ctx}: invalid tone '{tone}' (allowed: {sorted(VALID_CHOICE_TONES)})"
                )
            next_id = choice.get("nextStepId")
            if not _is_non_empty_str(next_id):
                errors.append(f"{choice_ctx}: 'nextStepId' must be a non-empty string")
            elif raw_sid in adjacency:
                adjacency[raw_sid].append(next_id)
            if not _is_non_negative_number(choice.get("extraCostDiv")):
                errors.append(
                    f"{choice_ctx}: 'extraCostDiv' must be a non-negative number (not bool)"
                )

    if terminal_count < 1:
        errors.append(f"{prefix}: recipe must contain at least 1 terminal step")

    start_step_id = recipe.get("startStepId")
    if _is_non_empty_str(start_step_id) and start_step_id not in seen_step_ids:
        errors.append(
            f"{prefix}: startStepId '{start_step_id}' does not match any step.id"
        )

    # Check broken nextStepId references
    valid_edges: dict[str, list[str]] = {sid: [] for sid in step_ids}
    for sid in step_ids:
        for target in adjacency.get(sid, []):
            if target not in seen_step_ids:
                errors.append(
                    f"{prefix} step '{sid}': choice nextStepId '{target}' does not exist"
                )
            else:
                valid_edges[sid].append(target)

    # DFS 3-color cycle detection (strict DAG across all nodes)
    color: dict[str, int] = {sid: 0 for sid in step_ids}  # 0=white, 1=gray, 2=black
    stack: list[str] = []
    reported_cycles: set[tuple[str, str]] = set()

    def dfs(node: str) -> None:
        color[node] = 1
        stack.append(node)
        for nxt in valid_edges.get(node, []):
            if color[nxt] == 1:
                edge = (node, nxt)
                if edge not in reported_cycles:
                    reported_cycles.add(edge)
                    cycle_start = stack.index(nxt)
                    cycle_path = " -> ".join(stack[cycle_start:] + [nxt])
                    errors.append(
                        f"{prefix} step '{node}': cycle detected ({cycle_path})"
                    )
            elif color[nxt] == 0:
                dfs(nxt)
        stack.pop()
        color[node] = 2

    for sid in step_ids:
        if color[sid] == 0:
            dfs(sid)

    # BFS reachability from startStepId
    if isinstance(start_step_id, str) and start_step_id in seen_step_ids:
        visited: set[str] = {start_step_id}
        queue: collections.deque[str] = collections.deque([start_step_id])
        while queue:
            cur = queue.popleft()
            for nxt in valid_edges.get(cur, []):
                if nxt not in visited:
                    visited.add(nxt)
                    queue.append(nxt)
        for sid in step_ids:
            if sid not in visited:
                errors.append(
                    f"{prefix} step '{sid}': unreachable from startStepId '{start_step_id}'"
                )

    return errors


def load_and_validate_shard(
    shard_path: Path,
    icons_dir: Path,
    forbidden_icons: set[str],
) -> tuple[list[dict], list[str]]:
    """Load one shard JSON file and validate its schema and all recipes."""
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

    recipes = data.get("recipes")
    if not isinstance(recipes, list) or len(recipes) == 0:
        errors.append(
            f"shard '{shard_path.name}': 'recipes' must be a non-empty list"
        )
        return [], errors

    seen_ids: set[str] = set()
    valid_recipes: list[dict] = []
    for idx, recipe in enumerate(recipes):
        recipe_errors = validate_recipe(recipe, icons_dir, forbidden_icons)
        errors.extend(f"[{shard_path.name}] {e}" for e in recipe_errors)
        if isinstance(recipe, dict):
            rid = recipe.get("id")
            if isinstance(rid, str) and rid:
                if rid in seen_ids:
                    errors.append(
                        f"[{shard_path.name}] duplicate recipe.id '{rid}' within shard"
                    )
                seen_ids.add(rid)
            valid_recipes.append(recipe)
        else:
            errors.append(f"[{shard_path.name}] recipes[{idx}] is not an object")

    return valid_recipes, errors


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
    trees_dir: Path,
    icons_dir: Path,
    crafting_json: Path,
    forbidden_icons: set[str] = FORBIDDEN_ICONS,
) -> tuple[dict | None, list[str]]:
    """Load, validate, and assemble all shards from trees_dir into catalog dict."""
    if not trees_dir.is_dir():
        return None, [f"trees directory does not exist: {trees_dir}"]

    shard_files = sorted(trees_dir.glob("*.json"))
    if not shard_files:
        return None, [f"no shard *.json files found in {trees_dir}"]

    all_recipes: list[dict] = []
    all_errors: list[str] = []
    global_ids: dict[str, str] = {}

    for shard_path in shard_files:
        recipes, errors = load_and_validate_shard(
            shard_path, icons_dir, forbidden_icons
        )
        all_errors.extend(errors)
        for recipe in recipes:
            rid = recipe.get("id")
            if isinstance(rid, str) and rid:
                if rid in global_ids:
                    all_errors.append(
                        f"duplicate recipe.id '{rid}' across shards "
                        f"'{global_ids[rid]}' and '{shard_path.name}'"
                    )
                else:
                    global_ids[rid] = shard_path.name
            all_recipes.append(recipe)

    if all_errors:
        return None, all_errors

    league, patch, snapshot_date = _read_crafting_meta(crafting_json)
    sources = sorted(
        {
            src
            for recipe in all_recipes
            for src in recipe.get("sources", [])
            if isinstance(src, str)
        }
    )

    catalog = {
        "meta": {
            "schemaVersion": SCHEMA_VERSION,
            "league": league,
            "patch": patch,
            "snapshotDate": snapshot_date,
            "recipeCount": len(all_recipes),
            "sources": sources,
        },
        "categories": CATEGORIES,
        "budgetTiers": BUDGET_TIERS,
        "statuses": STATUSES,
        "recipes": all_recipes,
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
        description="Validate craft-tree shards and build data/craft-trees.json."
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--check",
        action="store_true",
        help="Validate shards and verify data/craft-trees.json is up to date without writing.",
    )
    mode.add_argument(
        "--shard",
        type=Path,
        default=None,
        help="Validate a single shard file in isolation.",
    )
    parser.add_argument(
        "--trees-dir",
        type=Path,
        default=DEFAULT_TREES_DIR,
        help="Directory containing shard *.json files (default: data/trees).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT_PATH,
        help="Output path for assembled catalog (default: data/craft-trees.json).",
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
        recipes, errors = load_and_validate_shard(
            args.shard, args.icons_dir, FORBIDDEN_ICONS
        )
        if errors:
            for err in errors:
                print(f"ERROR: {err}", file=sys.stderr)
            return 1
        print(f"PASS: {len(recipes)} recipes valid")
        return 0

    catalog, errors = build_catalog(
        args.trees_dir, args.icons_dir, args.crafting_json, FORBIDDEN_ICONS
    )
    if errors or catalog is None:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    rendered = _serialize_catalog(catalog)
    display_out = _format_display_path(args.output)
    recipe_count = catalog["meta"]["recipeCount"]

    if args.check:
        if not args.output.is_file():
            print(
                f"ERROR: {display_out} does not exist (run scripts/build_craft_trees.py to build)",
                file=sys.stderr,
            )
            return 1
        existing = args.output.read_text(encoding="utf-8")
        if existing != rendered:
            print(
                f"ERROR: {display_out} is out of date with shards in {args.trees_dir}",
                file=sys.stderr,
            )
            return 1
        print(f"CHECK PASS: {display_out} ({recipe_count} recipes, 0 errors)")
        return 0

    _atomic_write_text(args.output, rendered)
    print(f"BUILT: {display_out} ({recipe_count} recipes, 0 errors)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
