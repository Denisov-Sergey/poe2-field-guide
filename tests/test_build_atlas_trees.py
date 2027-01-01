#!/usr/bin/env python3
"""TDD unit and integration tests for scripts/build_atlas_trees.py."""
import copy
import json
import math
import sys
import unittest
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = PROJECT_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import build_atlas_trees  # noqa: E402


class TestCleanPoeMarkup(unittest.TestCase):
    def test_strips_pipe_tags_keeps_display_text(self) -> None:
        raw = "Manipulate [ContainsAbyss|Abyss] Pits throughout Areas"
        self.assertEqual(
            build_atlas_trees.clean_poe_markup(raw),
            "Manipulate Abyss Pits throughout Areas",
        )

    def test_strips_simple_bracket_tags(self) -> None:
        raw = "[Abyss] monsters drop [Waystones]"
        self.assertEqual(
            build_atlas_trees.clean_poe_markup(raw),
            "Abyss monsters drop Waystones",
        )

    def test_strips_span_and_br_tags_and_entities(self) -> None:
        raw = (
            '[ContainsAbyss|Abyssal] Monsters have <span class="mod-value">10</span>% '
            'increased [MonsterEffectiveness|Effectiveness]<br/>&amp; <span class="secondary">extra</span>'
        )
        self.assertEqual(
            build_atlas_trees.clean_poe_markup(raw),
            "Abyssal Monsters have 10% increased Effectiveness & extra",
        )

    def test_handles_nested_and_multiple_brackets(self) -> None:
        raw = "Gain [Outer|[Inner|Bonus]] and [TagA|First] + [TagB|Second]   spaces"
        self.assertEqual(
            build_atlas_trees.clean_poe_markup(raw),
            "Gain Bonus and First + Second spaces",
        )


class TestGeometryAndArcs(unittest.TestCase):
    def test_compute_node_positions_polar(self) -> None:
        constants = {
            "skillsPerOrbit": [1, 12, 24, 24],
            "orbitRadii": [0, 82, 162, 335],
        }
        groups = {
            "1": {"x": 100.0, "y": 200.0, "orbits": [0, 1], "nodes": ["10", "11", "12"]},
        }
        nodes = {
            "10": {"skill": 10, "group": 1, "orbit": 0, "orbitIndex": 0},
            "11": {"skill": 11, "group": 1, "orbit": 1, "orbitIndex": 0},  # 0 deg -> (100, 200-82)
            "12": {"skill": 12, "group": 1, "orbit": 1, "orbitIndex": 3},  # 90 deg -> (100+82, 200)
        }
        pos = build_atlas_trees.compute_node_positions(groups, nodes, constants)
        self.assertEqual(pos["10"], (100, 200))
        self.assertEqual(pos["11"], (100, 118))
        self.assertEqual(pos["12"], (182, 200))

    def test_compute_arc_geometry_swap_directions_and_endpoints(self) -> None:
        x1, y1 = 0.0, 0.0
        x2, y2 = 100.0, 0.0
        radius = 100.0

        arc_ccw = build_atlas_trees.compute_arc_geometry(x1, y1, x2, y2, radius, swap=0)
        arc_cw = build_atlas_trees.compute_arc_geometry(x1, y1, x2, y2, radius, swap=1)

        self.assertEqual(arc_ccw["largeArc"], 0)
        self.assertEqual(arc_ccw["sweep"], 0)
        self.assertEqual(arc_cw["largeArc"], 0)
        self.assertEqual(arc_cw["sweep"], 1)

        # Centers should be mirrored across the chord (y = 0)
        self.assertLess(arc_ccw["cy"], 0)
        self.assertGreater(arc_cw["cy"], 0)
        self.assertAlmostEqual(arc_ccw["cy"], -arc_cw["cy"], places=2)

        # Both endpoints must lie on the circle within 0.1px
        for arc in (arc_ccw, arc_cw):
            d1 = math.hypot(x1 - arc["cx"], y1 - arc["cy"])
            d2 = math.hypot(x2 - arc["cx"], y2 - arc["cy"])
            self.assertLess(abs(d1 - arc["r"]), 0.1)
            self.assertLess(abs(d2 - arc["r"]), 0.1)

    def test_compute_arc_geometry_clamps_radius_when_chord_exceeds_diameter(self) -> None:
        arc = build_atlas_trees.compute_arc_geometry(0.0, 0.0, 200.0, 0.0, 50.0, swap=0)
        self.assertEqual(arc["r"], 100.0)
        self.assertEqual(arc["cx"], 100.0)
        self.assertEqual(arc["cy"], 0.0)


def _make_mock_raw_pair() -> tuple[dict, dict]:
    """Minimal EN+RU raw poe2db payload with Abyss start + Lord of the Pit + wheel arc."""
    constants = {
        "skillsPerOrbit": [1, 12, 24, 24],
        "orbitRadii": [0, 82, 162, 335],
    }
    groups = {
        "10": {"x": 0.0, "y": 0.0, "orbits": [0, 3], "nodes": ["63227", "59654", "25005"]},
        "11": {"x": 0.0, "y": -500.0, "orbits": [0], "nodes": ["35469"]},
    }
    sprites = {
        "normalActive": {
            "0.5": {
                "filename": "/data/atlas-skill-tree/1.0/assets/atlas-skills-4.webp",
                "w": 690,
                "h": 604,
                "coords": {
                    "Art/2DArt/SkillIcons/passives/MasteryBlank.png": {"x": 0, "y": 0, "w": 34, "h": 34},
                    "Art/Small.png": {"x": 34, "y": 0, "w": 34, "h": 34},
                },
            }
        },
        "notableActive": {
            "0.5": {
                "filename": "/data/atlas-skill-tree/1.0/assets/atlas-skills-4.webp",
                "w": 690,
                "h": 604,
                "coords": {
                    "Art/Pit.png": {"x": 49, "y": 34, "w": 49, "h": 49},
                },
            }
        },
        "keystoneActive": {
            "0.5": {
                "filename": "/data/atlas-skill-tree/1.0/assets/atlas-skills-4.webp",
                "w": 690,
                "h": 604,
                "coords": {
                    "Art/Pit.png": {"x": 69, "y": 328, "w": 69, "h": 69},
                },
            }
        },
        "frame": {
            "0.5": {
                "filename": "/data/atlas-skill-tree/1.0/assets/atlas-frame-4.webp",
                "w": 435,
                "h": 405,
                "coords": {
                    "PSSkillFrame": {"x": 337, "y": 294, "w": 51, "h": 51},
                    "PSSkillFrameActive": {"x": 363, "y": 198, "w": 51, "h": 51},
                    "NotableFrameUnallocated": {"x": 109, "y": 294, "w": 76, "h": 76},
                    "NotableFrameAllocated": {"x": 261, "y": 294, "w": 76, "h": 76},
                    "KeystoneFrameUnallocated": {"x": 145, "y": 147, "w": 109, "h": 111},
                    "KeystoneFrameAllocated": {"x": 0, "y": 294, "w": 109, "h": 111},
                },
            }
        },
    }
    en_nodes = {
        "root": {"group": 0, "orbit": 0, "orbitIndex": 0, "in": [], "out": ["63227"]},
        "63227": {
            "skill": 63227,
            "group": 10,
            "orbit": 0,
            "orbitIndex": 0,
            "id": "AtlasAbyssStart",
            "name": "AtlasAbyssStart",
            "icon": "Art/2DArt/SkillIcons/passives/MasteryBlank.png",
            "stats": [],
            "connections": [{"id": "59654", "orbit": 2147483647}],
        },
        "59654": {
            "skill": 59654,
            "group": 10,
            "orbit": 3,
            "orbitIndex": 0,
            "id": "AtlasAbyssSmall1",
            "name": "Abyssal Reach",
            "icon": "Art/Small.png",
            "stats": ["+10% [ContainsAbyss|Abyss] chance"],
            "connections": [{"id": "25005", "orbit": 0}],  # same group+orbit => arc!
        },
        "25005": {
            "skill": 25005,
            "group": 10,
            "orbit": 3,
            "orbitIndex": 2,
            "id": "AtlasAbyssSmall2",
            "name": "Abyssal Depth",
            "icon": "Art/Small.png",
            "stats": ["+5% Pack Size"],
            "connections": [{"id": "35469", "orbit": -3}],  # signed orbit => arc!
        },
        "35469": {
            "skill": 35469,
            "group": 11,
            "orbit": 0,
            "orbitIndex": 0,
            "id": "AtlasAbyssNotable14__",
            "name": "Lord of the Pit",
            "icon": "Art/Pit.png",
            "stats": ["Manipulate [ContainsAbyss|Abyss] Pits throughout Areas"],
            "isKeystone": True,
            "isMultipleChoiceVariant": True,
            "variantEffects": [
                {"effect": 1, "stats": ["[ContainsAbyss|Abyss] Pits are scattered"]},
                {"effect": 2, "stats": ['Monsters have <span class="mod-value">10</span>% increased [MonsterEffectiveness|Effectiveness]']},
                {"effect": 3, "stats": ['[ContainsAbyss|Abysses] have a <span class="mod-value">20</span>% chance']},
            ],
            "connections": [{"id": "25005", "orbit": 3}],
        },
    }
    ru_nodes = copy.deepcopy(en_nodes)
    ru_nodes["59654"]["name"] = "Охват Бездны"
    ru_nodes["59654"]["stats"] = ["+10% шанс [ContainsAbyss|Бездны]"]
    ru_nodes["25005"]["name"] = "Глубина Бездны"
    ru_nodes["25005"]["stats"] = ["+5% размер групп"]
    ru_nodes["35469"]["name"] = "Повелитель Ямы"
    ru_nodes["35469"]["stats"] = ["Манипулирует провалами [ContainsAbyss|Бездны]"]
    ru_nodes["35469"]["variantEffects"] = [
        {"effect": 1, "stats": ["Провалы [ContainsAbyss|Бездны] разбросаны"]},
        {"effect": 2, "stats": ['Монстры имеют <span class="mod-value">10</span>% увеличение [MonsterEffectiveness|эффективности]']},
        {"effect": 3, "stats": ['[ContainsAbyss|Бездны] с <span class="mod-value">20</span>% шансом']},
    ]
    raw_en = {"constants": constants, "groups": groups, "nodes": en_nodes, "sprites": sprites}
    raw_ru = {"constants": constants, "groups": groups, "nodes": ru_nodes, "sprites": sprites}
    return raw_en, raw_ru


class TestBuildAtlasTreeMock(unittest.TestCase):
    def test_parses_lord_of_the_pit_and_edges(self) -> None:
        raw_en, raw_ru = _make_mock_raw_pair()
        abyss_spec = next(s for s in build_atlas_trees.TREE_SPECS if s["id"] == "abyss")
        dataset = build_atlas_trees.build_atlas_dataset(raw_en, raw_ru, tree_specs=[abyss_spec])

        self.assertEqual(len(dataset["trees"]), 1)
        tree = dataset["trees"][0]
        self.assertEqual(tree["id"], "abyss")
        self.assertEqual(tree["nodeCount"], 4)
        self.assertEqual(tree["multiChoiceCount"], 1)

        by_id = {n["id"]: n for n in tree["nodes"]}
        pit = by_id["35469"]
        self.assertEqual(pit["kind"], "keystone")
        self.assertEqual(pit["name"], "Lord of the Pit")
        self.assertEqual(pit["nameRu"], "Повелитель Ямы")
        self.assertTrue(pit["isMultiChoice"])
        self.assertEqual(len(pit["options"]), 3)
        self.assertEqual(pit["options"][0]["index"], 1)
        self.assertEqual(pit["options"][1]["stats"], ["Monsters have 10% increased Effectiveness"])
        self.assertEqual(pit["options"][1]["statsRu"], ["Монстры имеют 10% увеличение эффективности"])
        # Keystone must pick keystoneActive sprite (69x69), not notableActive (49x49)
        self.assertEqual(pit["sprite"], {"x": 69, "y": 328, "w": 69, "h": 69})

        # Edges: 3 unique undirected edges (no duplicate for 25005 <-> 35469)
        self.assertEqual(len(tree["edges"]), 3)
        edge_types = {(e["from"], e["to"]): e["type"] for e in tree["edges"]}
        # 63227 -> 59654 has orbit=2147483647 -> straight line
        self.assertEqual(edge_types.get(("63227", "59654")) or edge_types.get(("59654", "63227")), "line")
        # 59654 -> 25005 same group & orbit=3 -> arc
        self.assertEqual(edge_types.get(("59654", "25005")) or edge_types.get(("25005", "59654")), "arc")
        # 25005 -> 35469 signed orbit -> arc
        self.assertEqual(edge_types.get(("25005", "35469")) or edge_types.get(("35469", "25005")), "arc")


class TestValidateAtlasPayload(unittest.TestCase):
    def test_validator_catches_markup_jackpot_disconnect_and_bad_arc(self) -> None:
        raw_en, raw_ru = _make_mock_raw_pair()
        abyss_spec = next(s for s in build_atlas_trees.TREE_SPECS if s["id"] == "abyss")
        dataset = build_atlas_trees.build_atlas_dataset(raw_en, raw_ru, tree_specs=[abyss_spec])

        # Mutate to inject errors
        broken = copy.deepcopy(dataset)
        broken["trees"][0]["nodes"][0]["statsRu"] = ["Сырой [Tag|Текст] и <span class='x'>джекпот</span>"]
        # Break arc center
        for edge in broken["trees"][0]["edges"]:
            if edge["type"] == "arc":
                edge["cx"] += 50.0
                break
        # Disconnect last node
        broken["trees"][0]["nodes"][-1]["neighbors"] = []

        errors = build_atlas_trees.validate_atlas_payload(
            broken,
            expected_trees=1,
            expected_nodes=4,
            min_multi_choice=1,
            check_files=False,
        )
        joined = "\n".join(errors)
        self.assertIn("raw markup", joined.lower())
        self.assertIn("джекпот", joined.lower())
        self.assertIn("arc", joined.lower())
        self.assertIn("bfs", joined.lower())

    def test_real_atlas_dataset_passes_validation(self) -> None:
        atlas_path = PROJECT_ROOT / "data" / "atlas-1.0.json"
        self.assertTrue(
            atlas_path.is_file(),
            f"Expected {atlas_path} to exist (run `python scripts/build_atlas_trees.py --fetch`)",
        )
        payload = json.loads(atlas_path.read_text(encoding="utf-8"))
        errors = build_atlas_trees.validate_atlas_payload(
            payload,
            project_root=PROJECT_ROOT,
            check_files=True,
        )
        self.assertEqual(errors, [], f"Validation errors:\n" + "\n".join(errors))


class TestAtlasGuidesPayload(unittest.TestCase):
    def setUp(self) -> None:
        self.atlas = json.loads((PROJECT_ROOT / "data" / "atlas-1.0.json").read_text(encoding="utf-8"))
        self.guides_text = (PROJECT_ROOT / "data" / "atlas-guides.json").read_text(encoding="utf-8")
        self.guides = json.loads(self.guides_text)
        self.trees = {t["id"]: t for t in self.atlas["trees"]}

    def test_multi_choice_guides_intact_and_no_forbidden_slang(self) -> None:
        self.assertNotIn("джекпот", self.guides_text.lower())
        mc_guides = self.guides.get("multiChoiceGuides", {})
        all_mc_nodes = {
            n["id"]: n
            for t in self.atlas["trees"]
            for n in t["nodes"]
            if n.get("isMultiChoice")
        }
        self.assertEqual(len(all_mc_nodes), 48)
        self.assertEqual(set(mc_guides.keys()), set(all_mc_nodes.keys()))
        total_opts = 0
        for nid, node in all_mc_nodes.items():
            entry = mc_guides[nid]
            opts = entry.get("options", {})
            self.assertEqual(len(opts), len(node["options"]), f"Option count mismatch for multi-node {nid}")
            total_opts += len(opts)
        self.assertEqual(total_opts, 155)

    def test_all_trees_have_two_full_100_percent_builds(self) -> None:
        builds = self.guides.get("builds", [])
        self.assertEqual(len(builds), 14, f"Expected 14 builds (2 per tree), got {len(builds)}")

        per_tree: dict[str, list[dict]] = {tid: [] for tid in self.trees}
        seen_ids: set[str] = set()
        for build in builds:
            bid = build["id"]
            self.assertNotIn(bid, seen_ids, f"Duplicate build id {bid}")
            seen_ids.add(bid)
            tid = build["tree"]
            self.assertIn(tid, self.trees, f"Unknown tree {tid} in build {bid}")
            per_tree[tid].append(build)

        for tid, tree_builds in per_tree.items():
            self.assertGreaterEqual(
                len(tree_builds),
                2,
                f"Tree {tid} must have at least 2 builds, got {len(tree_builds)}",
            )

    def test_builds_full_coverage_connectivity_stages_choices_and_difficulty(self) -> None:
        valid_levels = {"easy", "medium", "hard"}
        for build in self.guides["builds"]:
            bid = build["id"]
            tree = self.trees[build["tree"]]
            node_by_id = {n["id"]: n for n in tree["nodes"]}
            order = build["order"]

            # 100% node coverage, points == len(nodes) - 1, root first, no duplicates
            self.assertEqual(
                len(order),
                len(tree["nodes"]),
                f"{bid}: order length {len(order)} != tree nodes {len(tree['nodes'])}",
            )
            self.assertEqual(
                build["points"],
                len(tree["nodes"]) - 1,
                f"{bid}: points {build['points']} != {len(tree['nodes']) - 1}",
            )
            self.assertEqual(order[0], tree["startId"], f"{bid}: order[0] must be tree startId")
            self.assertEqual(len(set(order)), len(order), f"{bid}: duplicate nodes in order")
            self.assertEqual(set(order), set(node_by_id.keys()), f"{bid}: order nodes mismatch tree nodes")

            # Strict prefix connectivity along tree.edges
            adj: dict[str, set[str]] = {nid: set() for nid in node_by_id}
            for edge in tree["edges"]:
                adj[edge["from"]].add(edge["to"])
                adj[edge["to"]].add(edge["from"])
            visited = {order[0]}
            for step_idx, nid in enumerate(order[1:], start=2):
                self.assertTrue(
                    any(nbr in visited for nbr in adj[nid]),
                    f"{bid}: step {step_idx} node {nid} is not adjacent to any previous node",
                )
                visited.add(nid)

            # Stages: exactly 3 stages covering 1..len(order) without gaps or overlaps
            stages = build.get("stages", [])
            self.assertEqual(len(stages), 3, f"{bid}: expected exactly 3 stages")
            self.assertEqual(stages[0]["fromStep"], 1, f"{bid}: stage 1 must start at step 1")
            for idx, st in enumerate(stages):
                self.assertEqual(st.get("id"), idx + 1, f"{bid}: stage {idx+1} id mismatch")
                for field in ("label", "shortLabel", "why"):
                    val = st.get(field)
                    self.assertIsInstance(val, str, f"{bid}: stage {idx+1} {field} must be str")
                    self.assertTrue(val.strip(), f"{bid}: stage {idx+1} {field} must be non-empty")
                self.assertLessEqual(st["fromStep"], st["uptoStep"], f"{bid}: stage {idx+1} inverted range")
                if idx > 0:
                    self.assertEqual(
                        st["fromStep"],
                        stages[idx - 1]["uptoStep"] + 1,
                        f"{bid}: stage {idx+1} gap/overlap after stage {idx}",
                    )
            self.assertEqual(stages[2]["uptoStep"], len(order), f"{bid}: stage 3 must end at {len(order)}")

            # 100% multi-choice coverage in choices
            choices = build.get("choices", {})
            mc_nodes = {n["id"]: n for n in tree["nodes"] if n.get("isMultiChoice")}
            self.assertEqual(
                set(choices.keys()),
                set(mc_nodes.keys()),
                f"{bid}: choices must cover 100% of tree multi-choice nodes",
            )
            for nid, choice_idx in choices.items():
                max_opt = len(mc_nodes[nid]["options"])
                self.assertIsInstance(choice_idx, int, f"{bid}: choice for {nid} must be int")
                self.assertTrue(
                    1 <= choice_idx <= max_opt,
                    f"{bid}: choice {nid}={choice_idx} out of 1..{max_opt}",
                )

            # Farm type and difficulty metadata
            for field in ("farmType", "difficulty", "difficultyNote"):
                val = build.get(field)
                self.assertIsInstance(val, str, f"{bid}: {field} must be str")
                self.assertTrue(val.strip(), f"{bid}: {field} must be non-empty")
            self.assertIn(
                build.get("difficultyLevel"),
                valid_levels,
                f"{bid}: difficultyLevel must be one of {valid_levels}",
            )


if __name__ == "__main__":
    unittest.main()
