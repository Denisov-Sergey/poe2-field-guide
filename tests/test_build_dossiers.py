#!/usr/bin/env python3
"""Unit and CLI tests for scripts/build_dossiers.py and data/dossiers.schema.json."""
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

import build_dossiers  # noqa: E402


def make_valid_dossier(
    dossier_id: str = "gloves-2s-horror",
    legacy_ids: list[str] | None = None,
) -> dict:
    """Build a minimal valid Dossier object with subTabs, tooltips, paths, and farmingSources."""
    return {
        "id": dossier_id,
        "legacyIds": ["gloves-legacy"] if legacy_ids is None else legacy_ids,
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
        "evLink": "gloves",
        "evergreenNote": "Механика Essence of Horror и Preserved Rib стабильна.",
        "leaguePriceNote": "Стоимость попытки ~2 Div на 31.12.2026.",
        "bases": {
            "cards": [
                {
                    "label": "База",
                    "value": "Massive Mitts ilvl 82+",
                    "note": "Ищите 2 сокета или чистую базу с высоким ES/Armour.",
                }
            ],
            "recycleCallout": {
                "title": "Reforging Bench 3-в-1",
                "text": "Три неудачные базы одного типа можно переплавить в новую чистую базу.",
                "icons": ["./assets/icons/massive-mitts.png"],
            },
        },
        "subTabs": [
            {
                "id": "base-es",
                "label": "ES-перчатки",
                "icon": "./assets/icons/massive-mitts.png",
                "summary": "Высокий Energy Shield и скорость атаки.",
            }
        ],
        "mods": [
            {
                "subTab": "base-es",
                "slot": "suffix",
                "tier": "S",
                "en": "+2 to Level of all Melee Skills",
                "ru": "+2 к уровню всех умений ближнего боя",
                "who": "Melee / Quarterstaff",
                "ilvl": "81+",
            },
            {
                "subTab": None,
                "slot": "prefix",
                "tier": "A",
                "en": "+50 to maximum Life",
                "ru": "+50 к максимуму здоровья",
                "who": "Все билды через Life",
                "ilvl": None,
            },
        ],
        "traps": [
            {
                "en": "Omen of the Liege",
                "ru": "Предзнаменование Сюзерена",
                "reason": "Вырезано / не даёт нужный пул в 1.0.",
            }
        ],
        "tooltips": [
            {
                "subTab": "base-es",
                "rarity": "rare",
                "name": "Brimstone Grip",
                "base": "Massive Mitts",
                "badge": "Топ-прок",
                "priceHint": "25–40 Div",
                "mods": [
                    {
                        "en": "100% increased Effect of Socketed Items",
                        "ru": "100% усиление эффекта вставленных предметов",
                        "kind": "explicit",
                    },
                    {
                        "en": "+25% to Chaos Resistance",
                        "ru": "+25% к сопротивлению хаосу",
                        "kind": "crafted",
                    },
                ],
            }
        ],
        "paths": [
            {
                "id": "path-horror-rib",
                "title": "Основной путь: Horror + Rib",
                "budgetLabel": "~2 Div / попытка",
                "status": "active",
                "summary": "Стабильный крафт без дорогих оменов.",
                "metrics": [
                    {"label": "Средняя стоимость", "value": "1.97 Div"},
                ],
                "steps": [
                    {
                        "num": 1,
                        "title": "Применить Essence of Horror",
                        "icon": "./assets/icons/essence-of-horror.png",
                        "action": "Киньте Essence of Horror в базу с 2 сокетами.",
                        "costLabel": "1.24 Div",
                    },
                    {
                        "num": 2,
                        "title": "Докинуть Preserved Rib",
                        "icon": "./assets/icons/preserved-rib.png",
                        "action": "Используйте Dextral Necromancy + Preserved Rib.",
                        "costLabel": "0.29 Div",
                    },
                ],
                "outcomes": [
                    {
                        "tone": "good",
                        "label": "Топ-прок",
                        "text": "Выпали +2 Melee и Chaos Resistance — выставляйте за 25+ Div.",
                    },
                    {
                        "tone": "mid",
                        "label": "Середняк",
                        "text": "Продайте базу за 4–6 Div, чтобы отбить валюту.",
                    },
                    {
                        "tone": "stop",
                        "label": "Стоп-лосс",
                        "text": "При мусорных суффиксах не тратьте Annul — отправьте в 3-в-1.",
                    },
                ],
            }
        ],
        "farmingSources": [
            {
                "icon": "./assets/icons/essence-of-horror.png",
                "en": "Essence of Horror",
                "ru": "Сущность Ужаса",
                "where": "Карты с алтарями Essences + Corrupted Essences",
                "advice": "Фармите на T15 с очками атласа на сущности.",
            }
        ],
    }


def make_valid_cheatsheet() -> dict:
    """Build a minimal valid id-cheatsheet.json object."""
    return {
        "patchNote": "Актуально для патча 1.0.1.1 (Conquerors of Wraeclast).",
        "corrections101": [
            {
                "slot": "Перчатки",
                "title": "Essence of Horror на 2S базах",
                "detail": "Работает без Omen of the Liege; проверяйте 2 сокета до крафта.",
            }
        ],
        "evergreenSlots": [
            {
                "slot": "Ботинки",
                "slotEn": "Boots",
                "icon": "./assets/icons/sandsworn-sandals.png",
                "levelCap": "ilvl 82+",
                "flatRule": "30–35% Movement Speed — обязательный якорь цены.",
                "hooks": [
                    {
                        "en": "35% increased Movement Speed",
                        "ru": "35% повышение скорости передвижения",
                    }
                ],
                "redFlags": "Без скорости передвижения база почти не продаётся.",
            }
        ],
        "leagueMeta": {
            "league": "Conquerors of Wraeclast",
            "topBuilds": [
                {
                    "name": "Spark Stormweaver",
                    "demand": "Высокий спрос на ES-базы, +Skill Levels и Cast Speed.",
                }
            ],
            "hotBases": [
                {
                    "icon": "./assets/icons/massive-mitts.png",
                    "base": "Massive Mitts (2S)",
                    "why": "Лучшая база под крафт через Essence of Horror.",
                }
            ],
            "skipList": [
                "Низкоуровневые базы без сокетов и качества.",
            ],
        },
    }


class TestValidateDossierAndCheatsheet(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.icons_dir = Path(self.tmp.name) / "icons"
        self.icons_dir.mkdir(parents=True, exist_ok=True)
        for name in (
            "massive-mitts.png",
            "sandsworn-sandals.png",
            "essence-of-horror.png",
            "preserved-rib.png",
            "divine.png",
            "auric-gold.png",
            "omen-of-sinistral-exaltation.png",
            "omen-of-the-liege.png",
        ):
            (self.icons_dir / name).write_bytes(b"PNG")
        self.forbidden = {
            "auric-gold.png",
            "omen-of-sinistral-exaltation.png",
            "omen-of-the-liege.png",
        }

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_valid_dossier_passes(self) -> None:
        dossier = make_valid_dossier()
        errors = build_dossiers.validate_dossier(dossier, self.icons_dir, self.forbidden)
        self.assertEqual(errors, [])

    def test_valid_cheatsheet_passes(self) -> None:
        cheatsheet = make_valid_cheatsheet()
        errors = build_dossiers.validate_cheatsheet(
            cheatsheet, self.icons_dir, self.forbidden
        )
        self.assertEqual(errors, [])

    def test_forbids_jackpot_word_case_insensitively(self) -> None:
        dossier = make_valid_dossier()
        dossier["paths"][0]["outcomes"][0]["label"] = "ДЖЕКПОТ (BiS)"
        errors = build_dossiers.validate_dossier(dossier, self.icons_dir, self.forbidden)
        self.assertTrue(errors, "Expected error when forbidden word appears in dossier")
        self.assertTrue(
            any("джекпот" in e.lower() for e in errors),
            f"Expected forbidden word message, got: {errors}",
        )

        cheatsheet = make_valid_cheatsheet()
        cheatsheet["leagueMeta"]["skipList"].append("Не ждите джекпота с белой базы.")
        cs_errors = build_dossiers.validate_cheatsheet(
            cheatsheet, self.icons_dir, self.forbidden
        )
        self.assertTrue(cs_errors, "Expected error when forbidden word appears in cheatsheet")
        self.assertTrue(
            any("джекпот" in e.lower() for e in cs_errors),
            f"Expected forbidden word message, got: {cs_errors}",
        )

    def test_missing_or_forbidden_icon_fails(self) -> None:
        # Missing icon on dossier
        d_missing = make_valid_dossier()
        d_missing["icon"] = "./assets/icons/does-not-exist.png"
        errs = build_dossiers.validate_dossier(d_missing, self.icons_dir, self.forbidden)
        self.assertTrue(errs)
        self.assertIn("does-not-exist.png", "\n".join(errs))

        # Forbidden icon inside recycleCallout and step and farmingSources
        d_forbid = make_valid_dossier()
        d_forbid["bases"]["recycleCallout"]["icons"] = ["./assets/icons/auric-gold.png"]
        d_forbid["paths"][0]["steps"][0]["icon"] = "./assets/icons/omen-of-the-liege.png"
        d_forbid["farmingSources"][0]["icon"] = "./assets/icons/omen-of-sinistral-exaltation.png"
        errs_forbid = build_dossiers.validate_dossier(
            d_forbid, self.icons_dir, self.forbidden
        )
        joined = "\n".join(errs_forbid)
        self.assertIn("auric-gold.png", joined)
        self.assertIn("omen-of-the-liege.png", joined)
        self.assertIn("omen-of-sinistral-exaltation.png", joined)

        # Missing/forbidden icon in cheatsheet
        cs = make_valid_cheatsheet()
        cs["evergreenSlots"][0]["icon"] = "./assets/icons/missing-slot.png"
        cs["leagueMeta"]["hotBases"][0]["icon"] = "./assets/icons/auric-gold.png"
        cs_errs = build_dossiers.validate_cheatsheet(cs, self.icons_dir, self.forbidden)
        cs_joined = "\n".join(cs_errs)
        self.assertIn("missing-slot.png", cs_joined)
        self.assertIn("auric-gold.png", cs_joined)

    def test_missing_en_or_ru_translation_fails(self) -> None:
        dossier = make_valid_dossier()
        dossier["mods"][0]["ru"] = "   "
        dossier["tooltips"][0]["mods"][0]["en"] = ""
        errors = build_dossiers.validate_dossier(dossier, self.icons_dir, self.forbidden)
        joined = "\n".join(errors)
        self.assertIn("mods[0]", joined)
        self.assertIn("ru", joined)
        self.assertIn("tooltips[0]", joined)
        self.assertIn("en", joined)

    def test_invalid_enums_slot_tier_rarity_tone_category_fail(self) -> None:
        dossier = make_valid_dossier()
        dossier["category"] = "helmets"
        dossier["budgetTier"] = "ultra"
        dossier["status"] = "broken"
        dossier["mods"][0]["slot"] = "enchant"
        dossier["mods"][0]["tier"] = "SS+"
        dossier["tooltips"][0]["rarity"] = "mythic"
        dossier["tooltips"][0]["mods"][0]["kind"] = "veiled"
        dossier["paths"][0]["outcomes"][0]["tone"] = "profit"

        errors = build_dossiers.validate_dossier(dossier, self.icons_dir, self.forbidden)
        joined = "\n".join(errors)
        for token in (
            "category",
            "budgetTier",
            "status",
            "slot",
            "tier",
            "rarity",
            "kind",
            "tone",
        ):
            self.assertIn(token, joined, f"Expected validation error mentioning '{token}'")

    def test_requires_at_least_one_tooltip_path_and_farming_source(self) -> None:
        dossier = make_valid_dossier()
        dossier["tooltips"] = []
        dossier["paths"] = []
        dossier["farmingSources"] = []
        errors = build_dossiers.validate_dossier(dossier, self.icons_dir, self.forbidden)
        joined = "\n".join(errors)
        self.assertIn("tooltips", joined)
        self.assertIn("paths", joined)
        self.assertIn("farmingSources", joined)


class TestBuildDossiersCLI(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.dossiers_dir = self.root / "dossiers"
        self.dossiers_dir.mkdir(parents=True)
        self.icons_dir = self.root / "icons"
        self.icons_dir.mkdir(parents=True)
        for name in (
            "massive-mitts.png",
            "sandsworn-sandals.png",
            "essence-of-horror.png",
            "preserved-rib.png",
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
        self.cheatsheet_json = self.root / "id-cheatsheet.json"
        self.cheatsheet_json.write_text(
            json.dumps(make_valid_cheatsheet(), ensure_ascii=False),
            encoding="utf-8",
        )
        self.output_json = self.root / "dossiers.json"
        self.script = PROJECT_ROOT / "scripts" / "build_dossiers.py"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _run_cli(self, *extra_args: str) -> subprocess.CompletedProcess:
        cmd = [
            sys.executable,
            str(self.script),
            "--dossiers-dir",
            str(self.dossiers_dir),
            "--cheatsheet-path",
            str(self.cheatsheet_json),
            "--output",
            str(self.output_json),
            "--icons-dir",
            str(self.icons_dir),
            "--crafting-json",
            str(self.crafting_json),
            *extra_args,
        ]
        return subprocess.run(cmd, capture_output=True, text=True, check=False)

    def test_duplicate_id_and_legacy_id_across_shards_fail(self) -> None:
        sentinel = '{"sentinel": true}\n'
        self.output_json.write_text(sentinel, encoding="utf-8")

        d1 = make_valid_dossier("dossier-alpha", legacy_ids=["shared-legacy"])
        d2 = make_valid_dossier("dossier-beta", legacy_ids=["shared-legacy"])
        (self.dossiers_dir / "01-a.json").write_text(
            json.dumps({"shard": "a", "dossiers": [d1]}, ensure_ascii=False),
            encoding="utf-8",
        )
        (self.dossiers_dir / "02-b.json").write_text(
            json.dumps({"shard": "b", "dossiers": [d2]}, ensure_ascii=False),
            encoding="utf-8",
        )
        res_dup_legacy = self._run_cli()
        self.assertEqual(res_dup_legacy.returncode, 1)
        self.assertIn("shared-legacy", res_dup_legacy.stderr)
        self.assertEqual(self.output_json.read_text(encoding="utf-8"), sentinel)

        # Duplicate dossier.id across shards
        d2_dup = make_valid_dossier("dossier-alpha", legacy_ids=["other-legacy"])
        (self.dossiers_dir / "02-b.json").write_text(
            json.dumps({"shard": "b", "dossiers": [d2_dup]}, ensure_ascii=False),
            encoding="utf-8",
        )
        res_dup_id = self._run_cli()
        self.assertEqual(res_dup_id.returncode, 1)
        self.assertIn("dossier-alpha", res_dup_id.stderr)
        self.assertEqual(self.output_json.read_text(encoding="utf-8"), sentinel)

    def test_cli_shard_and_cheatsheet_isolation_modes(self) -> None:
        shard_ok = self.dossiers_dir / "gloves.json"
        shard_ok.write_text(
            json.dumps({"shard": "gloves", "dossiers": [make_valid_dossier()]}, ensure_ascii=False),
            encoding="utf-8",
        )
        res_shard_ok = self._run_cli("--shard", str(shard_ok))
        self.assertEqual(res_shard_ok.returncode, 0, res_shard_ok.stderr)
        self.assertIn("PASS:", res_shard_ok.stdout)

        bad_dossier = make_valid_dossier("bad-shard")
        bad_dossier["category"] = "nonexistent-cat"
        shard_bad = self.dossiers_dir / "bad.json"
        shard_bad.write_text(
            json.dumps({"shard": "bad", "dossiers": [bad_dossier]}, ensure_ascii=False),
            encoding="utf-8",
        )
        res_shard_bad = self._run_cli("--shard", str(shard_bad))
        self.assertEqual(res_shard_bad.returncode, 1)
        self.assertIn("nonexistent-cat", res_shard_bad.stderr)

        res_cs_ok = self._run_cli("--cheatsheet", str(self.cheatsheet_json))
        self.assertEqual(res_cs_ok.returncode, 0, res_cs_ok.stderr)
        self.assertIn("PASS:", res_cs_ok.stdout)

        bad_cs = make_valid_cheatsheet()
        bad_cs["patchNote"] = "Джекпот в каждом слоте"
        bad_cs_path = self.root / "bad-cheatsheet.json"
        bad_cs_path.write_text(json.dumps(bad_cs, ensure_ascii=False), encoding="utf-8")
        res_cs_bad = self._run_cli("--cheatsheet", str(bad_cs_path))
        self.assertEqual(res_cs_bad.returncode, 1)
        self.assertIn("джекпот", res_cs_bad.stderr.lower())

    def test_cli_build_and_check_roundtrip(self) -> None:
        d1 = make_valid_dossier("dossier-alpha", legacy_ids=["old-alpha"])
        d1["sources"] = ["source-b", "source-a"]
        d2 = make_valid_dossier("dossier-beta", legacy_ids=["old-beta"])
        d2["sources"] = ["source-a", "source-c"]
        # Give d2 a second path to verify pathCount == 3
        second_path = copy.deepcopy(d2["paths"][0])
        second_path["id"] = "path-budget-alt"
        d2["paths"].append(second_path)

        (self.dossiers_dir / "01-alpha.json").write_text(
            json.dumps({"shard": "alpha", "dossiers": [d1]}, ensure_ascii=False),
            encoding="utf-8",
        )
        (self.dossiers_dir / "02-beta.json").write_text(
            json.dumps({"shard": "beta", "dossiers": [d2]}, ensure_ascii=False),
            encoding="utf-8",
        )

        res_build = self._run_cli()
        self.assertEqual(res_build.returncode, 0, res_build.stderr)
        self.assertIn("BUILT:", res_build.stdout)

        built = json.loads(self.output_json.read_text(encoding="utf-8"))
        self.assertEqual(built["meta"]["schemaVersion"], "2.0")
        self.assertEqual(built["meta"]["league"], "Conquerors of Wraeclast")
        self.assertEqual(built["meta"]["patch"], "1.0.1.1")
        self.assertEqual(built["meta"]["snapshotDate"], "2026-12-31")
        self.assertEqual(built["meta"]["dossierCount"], 2)
        self.assertEqual(built["meta"]["pathCount"], 3)
        self.assertEqual(built["meta"]["sources"], ["source-a", "source-b", "source-c"])
        self.assertEqual(len(built["categories"]), 8)
        self.assertEqual(len(built["budgetTiers"]), 3)
        self.assertEqual(len(built["statuses"]), 3)
        self.assertEqual([d["id"] for d in built["dossiers"]], ["dossier-alpha", "dossier-beta"])
        self.assertEqual(
            built["idCheatsheet"]["patchNote"],
            "Актуально для патча 1.0.1.1 (Conquerors of Wraeclast).",
        )

        # --check passes when up to date
        res_check_ok = self._run_cli("--check")
        self.assertEqual(res_check_ok.returncode, 0, res_check_ok.stderr)

        # --check fails without overwriting when stale
        self.output_json.write_text('{"stale": true}\n', encoding="utf-8")
        res_check_stale = self._run_cli("--check")
        self.assertEqual(res_check_stale.returncode, 1)
        self.assertEqual(self.output_json.read_text(encoding="utf-8"), '{"stale": true}\n')


class TestDossiersSchemaFile(unittest.TestCase):
    def test_schema_json_is_valid_and_matches_contract(self) -> None:
        schema_path = PROJECT_ROOT / "data" / "dossiers.schema.json"
        self.assertTrue(schema_path.is_file(), f"Missing schema file: {schema_path}")
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        self.assertIn("$schema", schema)
        defs = schema.get("$defs", {})
        for name in (
            "Meta",
            "Shard",
            "Dossier",
            "ModRow",
            "Tooltip",
            "CraftPath",
            "FarmingSource",
            "IdCheatsheet",
        ):
            self.assertIn(name, defs, f"Missing $defs/{name}")
        self.assertEqual(defs["Meta"]["properties"]["schemaVersion"]["const"], "2.0")
        cat_enum = defs["Dossier"]["properties"]["category"]["enum"]
        self.assertEqual(
            cat_enum,
            [
                "jewels",
                "gloves",
                "boots",
                "rings",
                "amulets",
                "weapons",
                "offhand-sceptres",
                "atlas-other",
            ],
        )


if __name__ == "__main__":
    unittest.main()
