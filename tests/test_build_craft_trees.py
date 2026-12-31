#!/usr/bin/env python3
"""Unit and CLI tests for scripts/build_craft_trees.py and data/craft-trees.schema.json."""
import copy
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = PROJECT_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import build_craft_trees  # noqa: E402


def make_valid_recipe(recipe_id: str = "gloves-2s-horror") -> dict:
    """Build a minimal valid DAG recipe with diamond branching."""
    return {
        "id": recipe_id,
        "title": "Перчатки 2S (Horror + Rib)",
        "titleEn": "2S Gloves (Horror + Rib)",
        "category": "gloves",
        "budgetTier": "low",
        "budgetLabel": "До 15 Div",
        "status": "active",
        "icon": "./assets/icons/massive-mitts.png",
        "summary": "Бюджетный крафт перчаток через Essence of Horror и Preserved Rib.",
        "searchTags": ["gloves", "horror", "rib"],
        "sources": ["poe2db.tw (31.12.2026)", "poe.ninja (31.12.2026)"],
        "evergreenNote": "Механика Essence of Horror и Preserved Rib стабильна.",
        "leaguePriceNote": "Стоимость попытки ~2 Div на 31.12.2026.",
        "evLink": "gloves",
        "startStepId": "step-start",
        "steps": [
            {
                "id": "step-start",
                "kind": "action",
                "title": "Применить Essence of Horror",
                "icon": "./assets/icons/essence-of-horror.png",
                "instruction": "Киньте Essence of Horror в базу с 2 сокетами.",
                "costDiv": 1.24,
                "costLabel": "1.24 Div",
                "volatility": "market",
                "warning": None,
                "outcomeTone": "neutral",
                "choices": [
                    {
                        "label": "Выпал нужный суффикс",
                        "tone": "good",
                        "nextStepId": "step-branch-a",
                        "extraCostDiv": 0.0,
                    },
                    {
                        "label": "Средний прок",
                        "tone": "mid",
                        "nextStepId": "step-branch-b",
                        "extraCostDiv": 0.25,
                    },
                ],
            },
            {
                "id": "step-branch-a",
                "kind": "action",
                "title": "Докинуть Preserved Rib",
                "icon": "./assets/icons/preserved-rib.png",
                "instruction": "Активируйте Dextral Necromancy и примените Preserved Rib.",
                "costDiv": 0.29,
                "costLabel": "0.29 Div",
                "volatility": "evergreen",
                "warning": "Не используйте Omen of the Liege.",
                "outcomeTone": "neutral",
                "choices": [
                    {
                        "label": "Завершить крафт",
                        "tone": "good",
                        "nextStepId": "step-finish",
                        "extraCostDiv": 0,
                    }
                ],
            },
            {
                "id": "step-branch-b",
                "kind": "action",
                "title": "Спасти середняк",
                "icon": "./assets/icons/chaos.png",
                "instruction": "Докрутите суффикс до продаваемого состояния.",
                "costDiv": 0.5,
                "costLabel": "0.50 Div",
                "volatility": "market",
                "warning": None,
                "outcomeTone": "salvage",
                "choices": [
                    {
                        "label": "На продажу",
                        "tone": "mid",
                        "nextStepId": "step-finish",
                        "extraCostDiv": 0,
                    }
                ],
            },
            {
                "id": "step-finish",
                "kind": "terminal",
                "title": "Готовый предмет",
                "icon": "./assets/icons/divine.png",
                "instruction": "Выставьте предмет на рынок.",
                "costDiv": 0,
                "costLabel": "0 Div",
                "volatility": "evergreen",
                "warning": None,
                "outcomeTone": "profit",
                "choices": [],
            },
        ],
    }


class TestValidateRecipe(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.icons_dir = Path(self.tmp.name) / "icons"
        self.icons_dir.mkdir(parents=True, exist_ok=True)
        for name in (
            "massive-mitts.png",
            "essence-of-horror.png",
            "preserved-rib.png",
            "chaos.png",
            "divine.png",
            "omen-of-the-liege.png",
            "auric-gold.png",
            "omen-of-sinistral-exaltation.png",
        ):
            (self.icons_dir / name).write_bytes(b"PNG")
        self.forbidden = {
            "auric-gold.png",
            "omen-of-sinistral-exaltation.png",
            "omen-of-the-liege.png",
        }

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_valid_recipe_passes(self) -> None:
        recipe = make_valid_recipe()
        errors = build_craft_trees.validate_recipe(recipe, self.icons_dir, self.forbidden)
        self.assertEqual(errors, [])

    def test_broken_next_step_id_fails(self) -> None:
        recipe = make_valid_recipe()
        recipe["steps"][0]["choices"][0]["nextStepId"] = "step-does-not-exist"
        errors = build_craft_trees.validate_recipe(recipe, self.icons_dir, self.forbidden)
        self.assertTrue(errors, "Expected error for broken nextStepId")
        joined = "\n".join(errors)
        self.assertIn("gloves-2s-horror", joined)
        self.assertIn("step-start", joined)
        self.assertIn("step-does-not-exist", joined)

    def test_cycle_detection_fails(self) -> None:
        # Multi-node cycle: step-start -> step-branch-a -> step-start
        recipe = make_valid_recipe()
        recipe["steps"][1]["choices"].append(
            {
                "label": "Повторить сначала",
                "tone": "warn",
                "nextStepId": "step-start",
                "extraCostDiv": 0,
            }
        )
        errors = build_craft_trees.validate_recipe(recipe, self.icons_dir, self.forbidden)
        self.assertTrue(any("cycle" in e.lower() or "цикл" in e.lower() for e in errors), errors)

        # Self-loop: step-branch-b -> step-branch-b
        recipe_self = make_valid_recipe("self-loop-test")
        recipe_self["steps"][2]["choices"][0]["nextStepId"] = "step-branch-b"
        errors_self = build_craft_trees.validate_recipe(recipe_self, self.icons_dir, self.forbidden)
        self.assertTrue(
            any("cycle" in e.lower() or "цикл" in e.lower() for e in errors_self),
            errors_self,
        )

    def test_missing_terminal_step_fails(self) -> None:
        recipe = make_valid_recipe()
        # Convert terminal step into action (creates both missing terminal & empty choices)
        recipe["steps"][-1]["kind"] = "action"
        errors = build_craft_trees.validate_recipe(recipe, self.icons_dir, self.forbidden)
        self.assertTrue(
            any("terminal" in e.lower() for e in errors),
            f"Expected terminal step error, got: {errors}",
        )

    def test_unreachable_step_fails(self) -> None:
        recipe = make_valid_recipe()
        recipe["steps"].append(
            {
                "id": "step-orphan",
                "kind": "terminal",
                "title": "Недостижимый шаг",
                "icon": "./assets/icons/divine.png",
                "instruction": "Сюда нельзя попасть.",
                "costDiv": 0,
                "costLabel": "0 Div",
                "volatility": "evergreen",
                "warning": None,
                "outcomeTone": "brick",
                "choices": [],
            }
        )
        errors = build_craft_trees.validate_recipe(recipe, self.icons_dir, self.forbidden)
        joined = "\n".join(errors)
        self.assertIn("step-orphan", joined)
        self.assertTrue(
            any("unreachable" in e.lower() or "недостиж" in e.lower() for e in errors),
            errors,
        )

    def test_missing_or_forbidden_icon_fails(self) -> None:
        # Missing file on disk
        recipe_missing = make_valid_recipe()
        recipe_missing["icon"] = "./assets/icons/nonexistent-orb.png"
        errors_missing = build_craft_trees.validate_recipe(
            recipe_missing, self.icons_dir, self.forbidden
        )
        self.assertTrue(errors_missing, "Expected error for missing icon file")

        # Forbidden icon that DOES exist on disk
        recipe_forbidden = make_valid_recipe()
        recipe_forbidden["steps"][0]["icon"] = "./assets/icons/omen-of-the-liege.png"
        errors_forbidden = build_craft_trees.validate_recipe(
            recipe_forbidden, self.icons_dir, self.forbidden
        )
        self.assertTrue(errors_forbidden, "Expected error for forbidden icon")
        self.assertIn("omen-of-the-liege.png", "\n".join(errors_forbidden))

        # Bad path format
        recipe_bad_path = make_valid_recipe()
        recipe_bad_path["icon"] = "assets/icons/massive-mitts.png"
        errors_bad = build_craft_trees.validate_recipe(
            recipe_bad_path, self.icons_dir, self.forbidden
        )
        self.assertTrue(errors_bad, "Expected error for invalid icon path format")

    def test_invalid_category_or_budget_fails(self) -> None:
        recipe = make_valid_recipe()
        recipe["category"] = "helmets"
        recipe["budgetTier"] = "ultra"
        recipe["status"] = "broken"
        recipe["steps"][0]["costDiv"] = True  # bool must be rejected
        recipe["steps"][0]["choices"][0]["extraCostDiv"] = -1
        recipe["steps"][-1]["choices"] = [
            {
                "label": "Лишний выбор у terminal",
                "tone": "good",
                "nextStepId": "step-start",
                "extraCostDiv": 0,
            }
        ]
        errors = build_craft_trees.validate_recipe(recipe, self.icons_dir, self.forbidden)
        joined = "\n".join(errors)
        self.assertIn("category", joined)
        self.assertIn("budgetTier", joined)
        self.assertIn("status", joined)
        self.assertIn("costDiv", joined)
        self.assertIn("extraCostDiv", joined)
        self.assertIn("terminal", joined)


class TestBuildCraftTreesCLI(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.trees_dir = self.root / "trees"
        self.trees_dir.mkdir(parents=True)
        self.icons_dir = self.root / "icons"
        self.icons_dir.mkdir(parents=True)
        for name in (
            "massive-mitts.png",
            "essence-of-horror.png",
            "preserved-rib.png",
            "chaos.png",
            "divine.png",
        ):
            (self.icons_dir / name).write_bytes(b"PNG")
        self.crafting_json = self.root / "crafting.json"
        self.crafting_json.write_text(
            json.dumps(
                {
                    "meta": {
                        "league": "Conquerors of Wraeclast",
                        "patch": "1.0.1.1",
                        "snapshotDate": "2026-12-31",
                    }
                }
            ),
            encoding="utf-8",
        )
        self.output_json = self.root / "craft-trees.json"
        self.script = PROJECT_ROOT / "scripts" / "build_craft_trees.py"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _run_cli(self, *extra_args: str) -> subprocess.CompletedProcess:
        cmd = [
            sys.executable,
            str(self.script),
            "--trees-dir",
            str(self.trees_dir),
            "--output",
            str(self.output_json),
            "--icons-dir",
            str(self.icons_dir),
            "--crafting-json",
            str(self.crafting_json),
            *extra_args,
        ]
        return subprocess.run(cmd, capture_output=True, text=True, check=False)

    def test_cli_shard_validation(self) -> None:
        shard_ok = self.trees_dir / "gloves.json"
        shard_ok.write_text(
            json.dumps({"shard": "gloves", "recipes": [make_valid_recipe()]}, ensure_ascii=False),
            encoding="utf-8",
        )
        res_ok = self._run_cli("--shard", str(shard_ok))
        self.assertEqual(res_ok.returncode, 0, res_ok.stderr)
        self.assertIn("PASS: 1 recipes valid", res_ok.stdout)

        bad_recipe = make_valid_recipe("bad-shard-recipe")
        bad_recipe["category"] = "invalid-cat"
        shard_bad = self.trees_dir / "bad.json"
        shard_bad.write_text(
            json.dumps({"shard": "bad", "recipes": [bad_recipe]}, ensure_ascii=False),
            encoding="utf-8",
        )
        res_bad = self._run_cli("--shard", str(shard_bad))
        self.assertEqual(res_bad.returncode, 1)
        self.assertIn("invalid-cat", res_bad.stderr)

    def test_cli_build_does_not_overwrite_on_error(self) -> None:
        sentinel = '{"sentinel": true}\n'
        self.output_json.write_text(sentinel, encoding="utf-8")

        r1 = make_valid_recipe("dup-recipe")
        r2 = copy.deepcopy(r1)
        (self.trees_dir / "a.json").write_text(
            json.dumps({"shard": "a", "recipes": [r1]}, ensure_ascii=False),
            encoding="utf-8",
        )
        (self.trees_dir / "b.json").write_text(
            json.dumps({"shard": "b", "recipes": [r2]}, ensure_ascii=False),
            encoding="utf-8",
        )

        res = self._run_cli()
        self.assertEqual(res.returncode, 1)
        self.assertIn("dup-recipe", res.stderr)
        self.assertEqual(self.output_json.read_text(encoding="utf-8"), sentinel)

    def test_cli_build_and_check_roundtrip(self) -> None:
        r1 = make_valid_recipe("recipe-alpha")
        r1["sources"] = ["source-b", "source-a"]
        r2 = make_valid_recipe("recipe-beta")
        r2["sources"] = ["source-a", "source-c"]

        (self.trees_dir / "01-alpha.json").write_text(
            json.dumps({"shard": "alpha", "recipes": [r1]}, ensure_ascii=False),
            encoding="utf-8",
        )
        (self.trees_dir / "02-beta.json").write_text(
            json.dumps({"shard": "beta", "recipes": [r2]}, ensure_ascii=False),
            encoding="utf-8",
        )

        res_build = self._run_cli()
        self.assertEqual(res_build.returncode, 0, res_build.stderr)
        self.assertIn("BUILT:", res_build.stdout)
        self.assertIn("(2 recipes, 0 errors)", res_build.stdout)

        built = json.loads(self.output_json.read_text(encoding="utf-8"))
        self.assertEqual(built["meta"]["schemaVersion"], "1.0")
        self.assertEqual(built["meta"]["league"], "Conquerors of Wraeclast")
        self.assertEqual(built["meta"]["patch"], "1.0.1.1")
        self.assertEqual(built["meta"]["snapshotDate"], "2026-12-31")
        self.assertEqual(built["meta"]["recipeCount"], 2)
        self.assertEqual(built["meta"]["sources"], ["source-a", "source-b", "source-c"])
        self.assertEqual(len(built["categories"]), 8)
        self.assertEqual(len(built["budgetTiers"]), 3)
        self.assertEqual(len(built["statuses"]), 3)
        self.assertEqual([r["id"] for r in built["recipes"]], ["recipe-alpha", "recipe-beta"])

        # --check passes when up to date
        res_check_ok = self._run_cli("--check")
        self.assertEqual(res_check_ok.returncode, 0, res_check_ok.stderr)

        # --check fails without overwriting when output is stale
        self.output_json.write_text('{"stale": true}\n', encoding="utf-8")
        res_check_stale = self._run_cli("--check")
        self.assertEqual(res_check_stale.returncode, 1)
        self.assertEqual(self.output_json.read_text(encoding="utf-8"), '{"stale": true}\n')


class TestCraftTreesSchemaFile(unittest.TestCase):
    def test_schema_json_is_valid_and_matches_contract(self) -> None:
        schema_path = PROJECT_ROOT / "data" / "craft-trees.schema.json"
        self.assertTrue(schema_path.is_file(), f"Missing schema file: {schema_path}")
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        self.assertIn("$schema", schema)
        defs = schema.get("$defs", {})
        for name in ("Recipe", "Step", "Choice", "Shard"):
            self.assertIn(name, defs)
        cat_enum = defs["Recipe"]["properties"]["category"]["enum"]
        self.assertEqual(
            cat_enum,
            [
                "gloves",
                "boots",
                "rings",
                "amulets",
                "weapons",
                "jewels-offhand",
                "tablets-prep",
                "uniques",
            ],
        )


if __name__ == "__main__":
    unittest.main()
