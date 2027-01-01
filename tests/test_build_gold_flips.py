#!/usr/bin/env python3
"""TDD unit and CLI tests for scripts/build_gold_flips.py."""
import json
import math
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = PROJECT_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import build_gold_flips  # noqa: E402

DIV_ID = "Metadata/Items/Currency/CurrencyModValues"
EX_ID = "Metadata/Items/Currency/CurrencyAddModToRare"
CHAOS_ID = "Metadata/Items/Currency/CurrencyRerollRare"
GCP_ID = "Metadata/Items/Currency/CurrencyGemQuality"
OMEN_ID = "Metadata/Items/Currency/OmenSinistralExaltation"
CATALYST_ID = "Metadata/Items/Currency/BreachCatalystFlesh"
ESSENCE_ID = "Metadata/Items/Currency/EssenceOfHorror"
RUNE_ID = "Metadata/Items/Currency/SoulCoreAzcapa"

LEAGUE = "Conquerors of Wraeclast"


def make_market(
    item_a: str,
    item_b: str,
    vol_a: int,
    vol_b: int,
    league: str = LEAGUE,
    bogus_ratio: bool = True,
) -> dict:
    """Create a GGG currency-exchange market record with optional bogus lowest/highest ratios."""
    return {
        "league": league,
        "market_id": f"{item_a}|{item_b}",
        "market_pair": [item_a, item_b],
        "volume_traded": {item_a: vol_a, item_b: vol_b},
        "lowest_stock": {item_a: 10, item_b: 10},
        "highest_stock": {item_a: 100, item_b: 100},
        # Deliberately extreme values to prove VWAP ignores lowest_ratio/highest_ratio
        "lowest_ratio": {item_a: 1, item_b: 999999} if bogus_ratio else {item_a: 1, item_b: 1},
        "highest_ratio": {item_a: 999999, item_b: 1} if bogus_ratio else {item_a: 1, item_b: 1},
    }


def make_sample_catalog() -> dict[str, dict[str, str]]:
    return {
        DIV_ID: {
            "name": "Divine Orb",
            "category": "currency",
            "iconUrl": "https://web.poecdn.com/gen/image/divine.png",
        },
        EX_ID: {
            "name": "Exalted Orb",
            "category": "currency",
            "iconUrl": "https://web.poecdn.com/gen/image/exalted.png",
        },
        CHAOS_ID: {
            "name": "Chaos Orb",
            "category": "currency",
            "iconUrl": "https://web.poecdn.com/gen/image/chaos.png",
        },
        GCP_ID: {
            "name": "Gemcutter's Prism",
            "category": "currency",
            "iconUrl": "https://web.poecdn.com/gen/image/gcp.png",
        },
        OMEN_ID: {
            "name": "Omen of Sinistral Exaltation",
            "category": "ritual",
            "iconUrl": "https://cdn.poe2scout.com/icons/omen.png",
        },
        CATALYST_ID: {
            "name": "Flesh Catalyst",
            "category": "breach",
            "iconUrl": "https://web.poecdn.com/gen/image/flesh.png",
        },
        ESSENCE_ID: {
            "name": "Essence of Horror",
            "category": "essences",
            "iconUrl": "https://web.poecdn.com/gen/image/horror.png",
        },
        RUNE_ID: {
            "name": "Soul Core of Azcapa",
            "category": "runes",
            "iconUrl": "https://web.poecdn.com/gen/image/azcapa.png",
        },
    }


def make_base_markets() -> list[dict]:
    """Base Div/Ex/Chaos markets matching realistic rates:
    exPerDiv = 300.0, chaosPerDiv = 20.0, exPerChaos = 16.0.
    """
    return [
        make_market(DIV_ID, EX_ID, 1000, 300000),      # exPerDiv = 300.0
        make_market(DIV_ID, CHAOS_ID, 2000, 40000),    # chaosPerDiv = 20.0
        make_market(CHAOS_ID, EX_ID, 5000, 80000),     # exPerChaos = 16.0
        # Other league noise (must be ignored)
        make_market(DIV_ID, EX_ID, 500, 999999, league="Standard"),
        # Inactive market (volume 0)
        make_market(GCP_ID, CHAOS_ID, 0, 0),
    ]


class TestNormalizationAndSanitization(unittest.TestCase):
    def test_normalize_category_maps_all_known_groups(self) -> None:
        self.assertEqual(build_gold_flips.normalize_category("currency"), "currency")
        self.assertEqual(build_gold_flips.normalize_category("ritual"), "ritual")
        self.assertEqual(build_gold_flips.normalize_category("breach"), "breach")
        self.assertEqual(build_gold_flips.normalize_category("delirium"), "delirium")
        self.assertEqual(build_gold_flips.normalize_category("essences"), "essences")
        self.assertEqual(build_gold_flips.normalize_category("runes"), "runes")
        self.assertEqual(build_gold_flips.normalize_category("soulcores"), "runes")
        self.assertEqual(build_gold_flips.normalize_category("ultimatum"), "runes")
        self.assertEqual(build_gold_flips.normalize_category("fragments"), "fragments")
        self.assertEqual(build_gold_flips.normalize_category("vaultkeys"), "fragments")
        self.assertEqual(build_gold_flips.normalize_category("pinnacle"), "fragments")
        self.assertEqual(build_gold_flips.normalize_category("idol"), "fragments")
        self.assertEqual(build_gold_flips.normalize_category("expedition"), "expedition")
        self.assertEqual(build_gold_flips.normalize_category("uncutgems"), "uncutgems")
        self.assertEqual(build_gold_flips.normalize_category("lineagesupportgems"), "uncutgems")
        self.assertEqual(build_gold_flips.normalize_category("abyss"), "other")
        self.assertEqual(build_gold_flips.normalize_category("verisium"), "other")
        self.assertEqual(build_gold_flips.normalize_category(None), "other")
        self.assertEqual(build_gold_flips.normalize_category(""), "other")

    def test_sanitize_icon_url_allows_only_trusted_https_hosts(self) -> None:
        self.assertEqual(
            build_gold_flips.sanitize_icon_url("https://web.poecdn.com/gen/image/a.png"),
            "https://web.poecdn.com/gen/image/a.png",
        )
        self.assertEqual(
            build_gold_flips.sanitize_icon_url("https://cdn.poe2scout.com/img/b.png"),
            "https://cdn.poe2scout.com/img/b.png",
        )
        self.assertEqual(build_gold_flips.sanitize_icon_url("http://web.poecdn.com/a.png"), "")
        self.assertEqual(build_gold_flips.sanitize_icon_url("https://web.poecdn.com.evil.com/a.png"), "")
        self.assertEqual(build_gold_flips.sanitize_icon_url("https://evil.example/a.png"), "")
        self.assertEqual(build_gold_flips.sanitize_icon_url("javascript:alert(1)"), "")
        self.assertEqual(build_gold_flips.sanitize_icon_url(""), "")
        self.assertEqual(build_gold_flips.sanitize_icon_url(None), "")

    def test_extract_catalog_from_poe2scout_pairs(self) -> None:
        pairs = [
            {
                "CurrencyOne": {
                    "BaseItemTypeId": GCP_ID,
                    "Text": "Gemcutter's Prism",
                    "CategoryApiId": "currency",
                    "IconUrl": "https://web.poecdn.com/gen/gcp.png",
                },
                "CurrencyTwo": {
                    "BaseItemTypeId": RUNE_ID,
                    "Text": "Soul Core of Azcapa",
                    "CategoryApiId": "ultimatum",
                    "IconUrl": "https://evil.example/bad.png",
                },
            }
        ]
        catalog = build_gold_flips.extract_catalog_from_pairs(pairs)
        self.assertEqual(catalog[GCP_ID]["name"], "Gemcutter's Prism")
        self.assertEqual(catalog[GCP_ID]["category"], "currency")
        self.assertEqual(catalog[GCP_ID]["iconUrl"], "https://web.poecdn.com/gen/gcp.png")
        self.assertEqual(catalog[RUNE_ID]["category"], "runes")
        self.assertEqual(catalog[RUNE_ID]["iconUrl"], "")


class TestVwapAndFlipComputation(unittest.TestCase):
    def test_rates_and_triangles_computed_strictly_from_vwap(self) -> None:
        markets = make_base_markets()
        payload = build_gold_flips.build_payload(
            markets=markets,
            catalog=make_sample_catalog(),
            hour_ts=1798790400,
            generated_at_utc="2027-01-01T10:05:00Z",
            fallback_used=False,
        )
        rates = payload["rates"]
        self.assertAlmostEqual(rates["exPerDiv"], 300.0, places=2)
        self.assertAlmostEqual(rates["chaosPerDiv"], 20.0, places=2)
        self.assertAlmostEqual(rates["exPerChaos"], 16.0, places=2)
        self.assertEqual(rates["divExVolDiv"], 1000)
        self.assertEqual(rates["divChaosVolDiv"], 2000)
        self.assertEqual(rates["chaosExVolChaos"], 5000)
        # Div -> Ex -> Chaos -> Div: (300 / 16 / 20 - 1) * 100 = -6.25%
        self.assertAlmostEqual(rates["triangleDivExChaosDivPct"], -6.25, places=2)
        # Div -> Chaos -> Ex -> Div: (20 * 16 / 300 - 1) * 100 = +6.67%
        self.assertAlmostEqual(rates["triangleDivChaosExDivPct"], 6.67, places=2)
        self.assertEqual(payload["meta"]["totalMarkets"], 4)
        self.assertEqual(payload["meta"]["activeMarkets"], 3)

    def test_all_four_routes_and_metrics(self) -> None:
        markets = make_base_markets()
        # 1) ex-to-div: GCP bought at 3 Ex, sold at 0.015 Div (exPerDiv=300)
        #    spread = (0.015 * 300 / 3 - 1) * 100 = +50.0%
        #    unitsPerDiv = 1 / 0.015 = 66.7 -> goldIntensity = high
        #    exVol = 60000 (200 Div equiv), divVol = 300 -> minLegDivEquiv = 200.0 -> high
        markets.append(make_market(GCP_ID, EX_ID, 20000, 60000))
        markets.append(make_market(GCP_ID, DIV_ID, 20000, 300))

        # 2) div-to-ex: Omen bought at 0.5 Div (unitsPerDiv=2.0 -> low), sold at 180 Ex
        #    spread = (180 / (0.5 * 300) - 1) * 100 = +20.0%
        #    exVol = 9000 (30 Div equiv), divVol = 50 -> minLegDivEquiv = 30.0 -> medium
        markets.append(make_market(OMEN_ID, DIV_ID, 100, 50))
        markets.append(make_market(OMEN_ID, EX_ID, 50, 9000))

        # 3) chaos-to-div: Catalyst bought at 2.0 Chaos, sold at 0.125 Div (unitsPerDiv=8.0 -> medium)
        #    chaosPerDiv = 20.0 -> spread = (0.125 * 20 / 2 - 1) * 100 = +25.0%
        #    chaosVol = 2000 (100 Div equiv), divVol = 25 -> minLegDivEquiv = 25.0 -> medium
        markets.append(make_market(CATALYST_ID, CHAOS_ID, 1000, 2000))
        markets.append(make_market(CATALYST_ID, DIV_ID, 200, 25))

        # 4) div-to-chaos: Essence bought at 0.25 Div (unitsPerDiv=4.0 -> medium), sold at 6.0 Chaos
        #    spread = (6.0 / (0.25 * 20) - 1) * 100 = +20.0%
        #    chaosVol = 1200 (60 Div equiv), divVol = 60 -> minLegDivEquiv = 60.0 -> high
        markets.append(make_market(ESSENCE_ID, DIV_ID, 240, 60))
        markets.append(make_market(ESSENCE_ID, CHAOS_ID, 200, 1200))

        payload = build_gold_flips.build_payload(
            markets=markets,
            catalog=make_sample_catalog(),
            hour_ts=1798790400,
            generated_at_utc="2027-01-01T10:05:00Z",
            fallback_used=False,
        )

        by_id = {f["id"]: f for f in payload["flips"]}
        self.assertIn(f"ex-to-div:{GCP_ID}", by_id)
        self.assertIn(f"div-to-ex:{OMEN_ID}", by_id)
        self.assertIn(f"chaos-to-div:{CATALYST_ID}", by_id)
        self.assertIn(f"div-to-chaos:{ESSENCE_ID}", by_id)

        gcp = by_id[f"ex-to-div:{GCP_ID}"]
        self.assertEqual(gcp["buyCurrency"], "Ex")
        self.assertEqual(gcp["sellCurrency"], "Div")
        self.assertAlmostEqual(gcp["spreadPct"], 50.0, places=2)
        self.assertAlmostEqual(gcp["conservativeSpreadPct"], 22.5, places=1)
        self.assertAlmostEqual(gcp["unitsPerDiv"], 66.7, places=1)
        self.assertEqual(gcp["goldIntensity"], "high")
        self.assertAlmostEqual(gcp["minLegDivEquiv"], 200.0, places=1)
        self.assertEqual(gcp["liquidityTier"], "high")
        expected_score = round(50.0 * math.log1p(200.0), 2)
        self.assertAlmostEqual(gcp["score"], expected_score, places=1)

        omen = by_id[f"div-to-ex:{OMEN_ID}"]
        self.assertEqual(omen["buyCurrency"], "Div")
        self.assertEqual(omen["sellCurrency"], "Ex")
        self.assertAlmostEqual(omen["spreadPct"], 20.0, places=2)
        self.assertEqual(omen["goldIntensity"], "low")
        self.assertEqual(omen["liquidityTier"], "medium")

        cat = by_id[f"chaos-to-div:{CATALYST_ID}"]
        self.assertEqual(cat["buyCurrency"], "Chaos")
        self.assertEqual(cat["sellCurrency"], "Div")
        self.assertAlmostEqual(cat["spreadPct"], 25.0, places=2)
        self.assertEqual(cat["goldIntensity"], "medium")

        ess = by_id[f"div-to-chaos:{ESSENCE_ID}"]
        self.assertEqual(ess["buyCurrency"], "Div")
        self.assertEqual(ess["sellCurrency"], "Chaos")
        self.assertAlmostEqual(ess["spreadPct"], 20.0, places=2)
        self.assertEqual(ess["liquidityTier"], "high")

        # Core currencies must never appear in flips or liquidExPairs
        flip_items = {f["baseItemTypeId"] for f in payload["flips"]}
        self.assertTrue(flip_items.isdisjoint({DIV_ID, EX_ID, CHAOS_ID}))
        liquid_items = {p["baseItemTypeId"] for p in payload["liquidExPairs"]}
        self.assertTrue(liquid_items.isdisjoint({DIV_ID, EX_ID, CHAOS_ID}))
        self.assertIn(GCP_ID, liquid_items)
        self.assertIn(OMEN_ID, liquid_items)
        # liquidExPairs sorted by exVolPerHour desc
        self.assertEqual(payload["liquidExPairs"][0]["baseItemTypeId"], GCP_ID)

    def test_thresholds_and_spread_bounds_filter_outliers(self) -> None:
        markets = make_base_markets()
        # Low volume (divVol=5 < 10) -> excluded
        markets.append(make_market(GCP_ID, EX_ID, 1000, 3000))
        markets.append(make_market(GCP_ID, DIV_ID, 333, 5))
        # Spread too high (> 75%): buy 1 Ex, sell 0.01 Div -> spread = 200% -> excluded
        markets.append(make_market(OMEN_ID, EX_ID, 5000, 5000))
        markets.append(make_market(OMEN_ID, DIV_ID, 2000, 20))
        # Spread too low (< 3%): buy 3 Ex, sell 0.0101 Div -> spread = 1% -> excluded
        markets.append(make_market(CATALYST_ID, EX_ID, 2000, 6000))
        markets.append(make_market(CATALYST_ID, DIV_ID, 2000, 20))

        payload = build_gold_flips.build_payload(
            markets=markets,
            catalog=make_sample_catalog(),
            hour_ts=1798790400,
            generated_at_utc="2027-01-01T10:05:00Z",
            fallback_used=False,
        )
        self.assertEqual(payload["flips"], [])

    def test_high_value_item_preserves_positive_units_per_div(self) -> None:
        markets = make_base_markets()
        # Expensive item: 25 Div per unit (unitsPerDiv = 0.04), bought at 6000 Ex -> spread = +25%
        markets.append(make_market(RUNE_ID, EX_ID, 10, 60000))
        markets.append(make_market(RUNE_ID, DIV_ID, 10, 250))

        payload = build_gold_flips.build_payload(
            markets=markets,
            catalog=make_sample_catalog(),
            hour_ts=1798790400,
            generated_at_utc="2027-01-01T10:05:00Z",
            fallback_used=False,
        )
        self.assertEqual(len(payload["flips"]), 1)
        fl = payload["flips"][0]
        self.assertGreater(fl["unitsPerDiv"], 0)
        self.assertAlmostEqual(fl["unitsPerDiv"], 0.04, places=4)
        self.assertEqual(fl["goldIntensity"], "low")
        self.assertEqual(build_gold_flips.validate_payload(payload), [])


class TestValidationAndCLI(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.output_path = self.root / "gold-flips.json"
        self.catalog_path = self.root / "exchange-catalog.json"
        self.script = PROJECT_ROOT / "scripts" / "build_gold_flips.py"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _make_valid_payload(self) -> dict:
        markets = make_base_markets()
        markets.append(make_market(GCP_ID, EX_ID, 20000, 60000))
        markets.append(make_market(GCP_ID, DIV_ID, 20000, 300))
        return build_gold_flips.build_payload(
            markets=markets,
            catalog=make_sample_catalog(),
            hour_ts=1798790400,
            generated_at_utc="2027-01-01T10:05:00Z",
            fallback_used=False,
        )

    def test_validate_payload_passes_and_rejects_forbidden_word(self) -> None:
        payload = self._make_valid_payload()
        self.assertEqual(build_gold_flips.validate_payload(payload), [])

        bad = json.loads(json.dumps(payload))
        bad["flips"][0]["name"] = "\u0414\u0436\u0435\u043a\u043f\u043e\u0442 \u041f\u0440\u0438\u0437\u043c\u0430"
        errors = build_gold_flips.validate_payload(bad)
        self.assertTrue(any("forbidden word" in e.lower() for e in errors), errors)

        bad_icon = json.loads(json.dumps(payload))
        bad_icon["flips"][0]["iconUrl"] = "https://evil.example/x.png"
        errors_icon = build_gold_flips.validate_payload(bad_icon)
        self.assertTrue(errors_icon)

    def test_non_best_effort_returns_1_and_preserves_existing_file(self) -> None:
        sentinel = json.dumps(self._make_valid_payload(), ensure_ascii=False)
        self.output_path.write_text(sentinel, encoding="utf-8")
        with mock.patch.object(
            build_gold_flips, "fetch_ggg_snapshot", side_effect=build_gold_flips.FetchError("offline")
        ):
            rc = build_gold_flips.run_fetch(
                output_path=self.output_path,
                catalog_path=self.catalog_path,
                best_effort=False,
            )
        self.assertEqual(rc, 1)
        self.assertEqual(self.output_path.read_text(encoding="utf-8"), sentinel)

    def test_fetch_ggg_falls_back_to_previous_hour_on_404(self) -> None:
        calls: list[int] = []

        def fake_fetch(url: str, timeout: int = 20) -> dict:
            ts = int(url.rsplit("/", 1)[-1])
            calls.append(ts)
            if len(calls) == 1:
                raise build_gold_flips.FetchError("HTTP 404")
            return {"markets": make_base_markets()}

        with mock.patch.object(build_gold_flips, "fetch_json", side_effect=fake_fetch):
            ts, data = build_gold_flips.fetch_ggg_snapshot(now_ts=1798794100)
        self.assertEqual(len(calls), 2)
        self.assertEqual(ts, 1798790400)
        self.assertIn("markets", data)

    def test_catalog_falls_back_to_local_cache_when_poe2scout_fails(self) -> None:
        cached = make_sample_catalog()
        self.catalog_path.write_text(json.dumps(cached), encoding="utf-8")
        with mock.patch.object(
            build_gold_flips, "fetch_json", side_effect=build_gold_flips.FetchError("timeout")
        ):
            catalog, fallback = build_gold_flips.load_or_fetch_catalog(self.catalog_path)
        self.assertTrue(fallback)
        self.assertEqual(catalog[GCP_ID]["name"], "Gemcutter's Prism")

    def test_cli_check_valid_and_invalid(self) -> None:
        payload = self._make_valid_payload()
        self.output_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

        res_ok = subprocess.run(
            [sys.executable, str(self.script), "--check", "--output", str(self.output_path)],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(res_ok.returncode, 0, res_ok.stderr)

        payload["meta"]["schemaVersion"] = "9.9"
        self.output_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        res_bad = subprocess.run(
            [sys.executable, str(self.script), "--check", "--output", str(self.output_path)],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(res_bad.returncode, 1)

    def test_best_effort_preserves_existing_file_on_network_error(self) -> None:
        sentinel = json.dumps(self._make_valid_payload(), ensure_ascii=False)
        self.output_path.write_text(sentinel, encoding="utf-8")
        with mock.patch.object(
            build_gold_flips, "fetch_ggg_snapshot", side_effect=build_gold_flips.FetchError("offline")
        ):
            rc = build_gold_flips.run_fetch(
                output_path=self.output_path,
                catalog_path=self.catalog_path,
                best_effort=True,
            )
        self.assertEqual(rc, 0)
        self.assertEqual(self.output_path.read_text(encoding="utf-8"), sentinel)

    def test_name_ru_populated_and_validated(self) -> None:
        markets = make_base_markets()
        markets.append(make_market(GCP_ID, EX_ID, 20000, 60000))
        markets.append(make_market(GCP_ID, DIV_ID, 20000, 300))
        ru_map = {GCP_ID: "Призма камнереза"}
        payload = build_gold_flips.build_payload(
            markets=markets,
            catalog=make_sample_catalog(),
            hour_ts=1798790400,
            generated_at_utc="2027-01-01T10:05:00Z",
            fallback_used=False,
            ru_names=ru_map,
        )
        self.assertEqual(payload["flips"][0]["nameRu"], "Призма камнереза")
        self.assertEqual(payload["liquidExPairs"][0]["nameRu"], "Призма камнереза")
        self.assertEqual(build_gold_flips.validate_payload(payload), [])

        bad = json.loads(json.dumps(payload))
        bad["flips"][0]["nameRu"] = 123
        errors = build_gold_flips.validate_payload(bad)
        self.assertTrue(any("nameRu" in e for e in errors), errors)

        missing_path = self.root / "nonexistent-ru-names.json"
        self.assertEqual(build_gold_flips.load_ru_names(missing_path), {})


if __name__ == "__main__":
    unittest.main()
