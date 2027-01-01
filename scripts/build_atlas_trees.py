#!/usr/bin/env python3
"""
Deterministic stdlib builder & offline validator for PoE 2 1.0 Atlas Passive Trees.

Fetches official 1.0 ("Conquerors of Wraeclast") EN/RU JSON and WebP sprite sheets
from poe2db.tw, computes 1-to-1 node coordinates and SVG arc geometry matching
poe2db's canvas renderer, cleans PoE markup, and writes data/atlas-1.0.json atomically.

Uses Python 3.11+ standard library only (no third-party packages).
"""
from __future__ import annotations

import argparse
import collections
import html
import json
import math
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT_PATH = PROJECT_ROOT / "data" / "atlas-1.0.json"
DEFAULT_ASSETS_DIR = PROJECT_ROOT / "assets" / "atlas"

SCHEMA_VERSION = "1.0"
GAME_VERSION = "1.0"
LEAGUE_NAME = "Conquerors of Wraeclast"
SOURCE_BASE_URL = "https://poe2db.tw/data/atlas-skill-tree/1.0/"

EN_JSON_URL = f"{SOURCE_BASE_URL}data_us.json"
RU_JSON_URL = f"{SOURCE_BASE_URL}data_ru.json"
SKILLS_WEBP_URL = f"{SOURCE_BASE_URL}assets/atlas-skills-4.webp"
FRAME_WEBP_URL = f"{SOURCE_BASE_URL}assets/atlas-frame-4.webp"

SKILLS_WEBP_REL = "./assets/atlas/atlas-skills-4.webp"
FRAME_WEBP_REL = "./assets/atlas/atlas-frame-4.webp"

INT32_MAX = 2147483647
ARC_ENDPOINT_TOLERANCE_PX = 2.5

TREE_SPECS: list[dict[str, str]] = [
    {
        "id": "global",
        "startId": "25703",
        "startCode": "AtlasGenericStart",
        "name": "Atlas (Global)",
        "nameRu": "Глобальный Атлас",
    },
    {
        "id": "ritual",
        "startId": "18887",
        "startCode": "AtlasRitualStart",
        "name": "Ritual",
        "nameRu": "Ритуал",
    },
    {
        "id": "abyss",
        "startId": "63227",
        "startCode": "AtlasAbyssStart",
        "name": "Abyss",
        "nameRu": "Бездна",
    },
    {
        "id": "incursion",
        "startId": "14255",
        "startCode": "AtlasIncursionStart_",
        "name": "Vaal Temple (Incursion)",
        "nameRu": "Храм Ваал",
    },
    {
        "id": "breach",
        "startId": "5477",
        "startCode": "AtlasBreachStart",
        "name": "Breach",
        "nameRu": "Разлом",
    },
    {
        "id": "delirium",
        "startId": "30679",
        "startCode": "AtlasDeliriumStart",
        "name": "Delirium",
        "nameRu": "Делириум",
    },
    {
        "id": "expedition",
        "startId": "25844",
        "startCode": "AtlasExpeditionStart",
        "name": "Expedition",
        "nameRu": "Экспедиция",
    },
]

_ORBIT_ANGLES_16 = [
    0, 30, 45, 60, 90, 120, 135, 150,
    180, 210, 225, 240, 270, 300, 315, 330,
]
_ORBIT_ANGLES_40 = [
    0, 10, 20, 30, 40, 45, 50, 60, 70, 80,
    90, 100, 110, 120, 130, 135, 140, 150, 160, 170,
    180, 190, 200, 210, 220, 225, 230, 240, 250, 260,
    270, 280, 290, 300, 310, 315, 320, 330, 340, 350,
]

_BR_TAG_RE = re.compile(r"<br\s*/?>", re.IGNORECASE)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_PIPE_BRACKET_RE = re.compile(r"\[[^\[\]|]+\|([^\[\]]+)\]")
_PLAIN_BRACKET_RE = re.compile(r"\[([^\[\]|]+)\]")
_WS_RE = re.compile(r"\s+")

_RAW_MARKUP_RE = re.compile(r"\[[^\[\]]*\||<span\b|<br\b", re.IGNORECASE)


def _js_round(value: float) -> int:
    """Match JavaScript Math.round() (round half toward +infinity)."""
    return math.floor(value + 0.5)


def clean_poe_markup(text: str) -> str:
    """Strip PoE bracket links ([Tag|Label] -> Label, [Label] -> Label) and HTML tags."""
    if not isinstance(text, str):
        return ""
    cleaned = _BR_TAG_RE.sub(" ", text)
    cleaned = _HTML_TAG_RE.sub("", cleaned)
    cleaned = html.unescape(cleaned)

    # Iteratively unwrap innermost brackets to handle nested tags cleanly.
    for _ in range(8):
        prev = cleaned
        cleaned = _PIPE_BRACKET_RE.sub(r"\1", cleaned)
        cleaned = _PLAIN_BRACKET_RE.sub(r"\1", cleaned)
        if cleaned == prev:
            break

    return _WS_RE.sub(" ", cleaned).strip()


def compute_orbit_angles(skills_per_orbit: list[int]) -> dict[int, list[float]]:
    """Compute radian angles per orbit matching poe2db's getOrbitAngles()."""
    deg_to_rad = math.pi / 180.0
    result: dict[int, list[float]] = {}
    for orbit_idx, count in enumerate(skills_per_orbit):
        if count == 16:
            degs = _ORBIT_ANGLES_16
        elif count == 40:
            degs = _ORBIT_ANGLES_40
        else:
            step = 360.0 / count if count else 0.0
            degs = [step * i for i in range(count)]
        result[orbit_idx] = [d * deg_to_rad for d in degs]
    return result


def compute_node_positions(
    groups: dict[str, dict[str, Any]],
    nodes: dict[str, dict[str, Any]],
    constants: dict[str, Any],
) -> dict[str, tuple[int, int]]:
    """Compute exact (x, y) coordinates for all nodes matching setNodesXY()."""
    orbit_radii: list[float] = constants["orbitRadii"]
    skills_per_orbit: list[int] = constants["skillsPerOrbit"]
    orbit_angles = compute_orbit_angles(skills_per_orbit)

    positions: dict[str, tuple[int, int]] = {}
    for group in groups.values():
        if not group or not group.get("nodes"):
            continue
        gx = float(group["x"])
        gy = float(group["y"])
        for nid_raw in group["nodes"]:
            nid = str(nid_raw)
            node = nodes.get(nid)
            if not node:
                continue
            orbit = int(node.get("orbit", 0))
            orbit_index = int(node.get("orbitIndex", 0))
            angle = orbit_angles[orbit][orbit_index]
            radius = float(orbit_radii[orbit])
            x = _js_round(gx + radius * math.sin(angle))
            y = _js_round(gy - radius * math.cos(angle))
            positions[nid] = (x, y)
    return positions


def compute_arc_geometry(
    x1: float,
    y1: float,
    x2: float,
    y2: float,
    radius: float,
    swap: int,
) -> dict[str, Any]:
    """
    Compute SVG arc parameters (r, cx, cy, largeArc, sweep) matching
    poe2db's traceSegmentPath() canvas arc math.
    """
    dx = x2 - x1
    dy = y2 - y1
    dist = math.hypot(dx, dy)
    r = max(float(radius), dist / 2.0)
    mx = (x1 + x2) / 2.0
    my = (y1 + y2) / 2.0
    h = math.sqrt(max(0.0, r * r - (dist * dist) / 4.0))
    counterclockwise = not bool(swap)
    sign = -1.0 if counterclockwise else 1.0
    denom = dist if dist != 0.0 else 1.0
    cx = mx + (-dy / denom) * h * sign
    cy = my + (dx / denom) * h * sign
    return {
        "r": round(r, 2),
        "cx": round(cx, 2),
        "cy": round(cy, 2),
        "largeArc": 0,
        "sweep": 1 if swap else 0,
    }


def _classify_node_kind(node_id: str, node: dict[str, Any], start_ids: set[str]) -> str:
    if node_id in start_ids:
        return "start"
    if node.get("isKeystone"):
        return "keystone"
    if node.get("isNotable"):
        return "notable"
    return "small"


def _lookup_node_sprite(
    icon: str | None,
    kind: str,
    sprite_buckets: dict[str, dict[str, dict[str, int]]],
) -> dict[str, int] | None:
    if not icon:
        return None
    if kind == "keystone":
        order = ("keystoneActive", "notableActive", "normalActive")
    elif kind == "notable":
        order = ("notableActive", "normalActive", "keystoneActive")
    else:
        order = ("normalActive", "notableActive", "keystoneActive")

    for bucket_name in order:
        rect = sprite_buckets.get(bucket_name, {}).get(icon)
        if rect:
            return {
                "x": int(rect["x"]),
                "y": int(rect["y"]),
                "w": int(rect["w"]),
                "h": int(rect["h"]),
            }
    return None


def _build_global_adjacency(nodes: dict[str, dict[str, Any]]) -> dict[str, set[str]]:
    adj: dict[str, set[str]] = collections.defaultdict(set)
    for nid, node in nodes.items():
        if nid == "root" or not isinstance(node, dict):
            continue
        for conn in node.get("connections", []):
            cid = str(conn.get("id", ""))
            if cid and cid != "root" and cid in nodes:
                adj[nid].add(cid)
                adj[cid].add(nid)
        for cid_raw in node.get("out", []):
            cid = str(cid_raw)
            if cid and cid != "root" and cid in nodes:
                adj[nid].add(cid)
                adj[cid].add(nid)
    return adj


def _collect_tree_component(start_id: str, adj: dict[str, set[str]]) -> set[str]:
    visited: set[str] = {start_id}
    queue: collections.deque[str] = collections.deque([start_id])
    while queue:
        cur = queue.popleft()
        for nb in adj.get(cur, ()):
            if nb not in visited:
                visited.add(nb)
                queue.append(nb)
    return visited


def _build_tree_edges(
    tree_node_ids: set[str],
    nodes: dict[str, dict[str, Any]],
    positions: dict[str, tuple[int, int]],
    orbit_radii: list[float],
    skills_per_orbit: list[int],
) -> list[dict[str, Any]]:
    """Build deduplicated undirected edges with exact arc/line geometry."""
    seen_pairs: set[tuple[int, int]] = set()
    edges: list[dict[str, Any]] = []

    # Iterate in ascending numeric ID order (matches V8 JS object key order in drawLines()).
    sorted_ids = sorted(tree_node_ids, key=int)

    def _add_edge(u_id: str, v_id: str, conn_orbit: int | None) -> None:
        if v_id not in tree_node_ids or u_id == v_id:
            return
        pair_key = (min(int(u_id), int(v_id)), max(int(u_id), int(v_id)))
        if pair_key in seen_pairs:
            return
        seen_pairs.add(pair_key)

        u_node = nodes[u_id]
        v_node = nodes[v_id]
        x1, y1 = positions[u_id]
        x2, y2 = positions[v_id]

        same_orbit = (
            u_node.get("group") == v_node.get("group")
            and u_node.get("orbit") == v_node.get("orbit")
            and int(u_node.get("orbit", 0)) > 0
            and int(u_node.get("orbit", 0)) < len(orbit_radii)
        )

        if same_orbit:
            orb = int(u_node["orbit"])
            radius = float(orbit_radii[orb])
            p = int(skills_per_orbit[orb])
            delta = (int(u_node["orbitIndex"]) - int(v_node["orbitIndex"]) + p) % p
            swap = 1 if delta > p / 2.0 else 0
            arc = compute_arc_geometry(x1, y1, x2, y2, radius, swap)
            signed_orbit = orb if swap == 0 else -orb
            edges.append({
                "from": u_id,
                "to": v_id,
                "type": "arc",
                "orbit": signed_orbit,
                **arc,
            })
        elif (
            conn_orbit is not None
            and conn_orbit != 0
            and conn_orbit != INT32_MAX
            and abs(conn_orbit) < len(orbit_radii)
        ):
            radius = float(orbit_radii[abs(conn_orbit)])
            swap = 0 if conn_orbit > 0 else 1
            arc = compute_arc_geometry(x1, y1, x2, y2, radius, swap)
            edges.append({
                "from": u_id,
                "to": v_id,
                "type": "arc",
                "orbit": int(conn_orbit),
                **arc,
            })
        else:
            edges.append({
                "from": u_id,
                "to": v_id,
                "type": "line",
            })

    for u_id in sorted_ids:
        u_node = nodes[u_id]
        for conn in u_node.get("connections", []):
            v_id = str(conn.get("id", ""))
            raw_orbit = conn.get("orbit")
            conn_orbit = int(raw_orbit) if raw_orbit is not None else 0
            _add_edge(u_id, v_id, conn_orbit)
        for v_raw in u_node.get("out", []):
            _add_edge(u_id, str(v_raw), None)

    edges.sort(key=lambda e: (min(int(e["from"]), int(e["to"])), max(int(e["from"]), int(e["to"]))))
    return edges


def build_atlas_dataset(
    raw_en: dict[str, Any],
    raw_ru: dict[str, Any],
    tree_specs: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """Transform raw EN + RU poe2db JSON payloads into our canonical data/atlas-1.0.json structure."""
    specs = tree_specs if tree_specs is not None else TREE_SPECS
    constants = raw_en["constants"]
    groups = raw_en["groups"]
    en_nodes = raw_en["nodes"]
    ru_nodes = raw_ru["nodes"]

    positions = compute_node_positions(groups, en_nodes, constants)
    global_adj = _build_global_adjacency(en_nodes)

    sprites_raw = raw_en["sprites"]
    skills_meta = sprites_raw["normalActive"]["0.5"]
    frame_meta = sprites_raw["frame"]["0.5"]

    sprite_buckets: dict[str, dict[str, dict[str, int]]] = {
        key: sprites_raw[key]["0.5"]["coords"]
        for key in ("normalActive", "notableActive", "keystoneActive")
        if key in sprites_raw and "0.5" in sprites_raw[key]
    }

    frames_out = {
        fname: {
            "x": int(rect["x"]),
            "y": int(rect["y"]),
            "w": int(rect["w"]),
            "h": int(rect["h"]),
        }
        for fname, rect in frame_meta["coords"].items()
    }

    start_ids = {s["startId"] for s in specs}
    orbit_radii = constants["orbitRadii"]
    skills_per_orbit = constants["skillsPerOrbit"]

    trees_out: list[dict[str, Any]] = []
    for spec in specs:
        start_id = spec["startId"]
        if start_id not in en_nodes:
            raise ValueError(f"Start node {start_id} ({spec['id']}) not found in raw EN nodes")

        comp_ids = _collect_tree_component(start_id, global_adj)
        edges = _build_tree_edges(comp_ids, en_nodes, positions, orbit_radii, skills_per_orbit)

        tree_neighbors: dict[str, set[str]] = collections.defaultdict(set)
        for edge in edges:
            tree_neighbors[edge["from"]].add(edge["to"])
            tree_neighbors[edge["to"]].add(edge["from"])

        xs = [positions[nid][0] for nid in comp_ids]
        ys = [positions[nid][1] for nid in comp_ids]
        bounds = {
            "minX": min(xs),
            "maxX": max(xs),
            "minY": min(ys),
            "maxY": max(ys),
        }

        nodes_out: list[dict[str, Any]] = []
        multi_count = 0
        for nid in sorted(comp_ids, key=int):
            en_n = en_nodes[nid]
            ru_n = ru_nodes.get(nid, {})
            kind = _classify_node_kind(nid, en_n, start_ids)
            x, y = positions[nid]

            if kind == "start":
                name_en = spec["name"]
                name_ru = spec["nameRu"]
            else:
                name_en = clean_poe_markup(en_n.get("name", ""))
                name_ru = clean_poe_markup(ru_n.get("name", "") or name_en)

            stats_en = [clean_poe_markup(s) for s in en_n.get("stats", []) if clean_poe_markup(s)]
            stats_ru = [clean_poe_markup(s) for s in ru_n.get("stats", []) if clean_poe_markup(s)]

            is_multi = bool(en_n.get("isMultipleChoiceVariant"))
            options: list[dict[str, Any]] = []
            if is_multi:
                multi_count += 1
                en_variants = en_n.get("variantEffects", [])
                ru_variants = ru_n.get("variantEffects", [])
                for idx, en_v in enumerate(en_variants, start=1):
                    ru_v = ru_variants[idx - 1] if idx - 1 < len(ru_variants) else {}
                    opt_stats_en = [
                        clean_poe_markup(s) for s in en_v.get("stats", []) if clean_poe_markup(s)
                    ]
                    opt_stats_ru = [
                        clean_poe_markup(s) for s in ru_v.get("stats", []) if clean_poe_markup(s)
                    ]
                    options.append({
                        "index": idx,
                        "stats": opt_stats_en,
                        "statsRu": opt_stats_ru,
                    })

            sprite_rect = _lookup_node_sprite(en_n.get("icon"), kind, sprite_buckets)

            nodes_out.append({
                "id": nid,
                "name": name_en,
                "nameRu": name_ru,
                "kind": kind,
                "x": x,
                "y": y,
                "group": int(en_n["group"]),
                "orbit": int(en_n["orbit"]),
                "orbitIndex": int(en_n["orbitIndex"]),
                "sprite": sprite_rect,
                "stats": stats_en,
                "statsRu": stats_ru,
                "isMultiChoice": is_multi,
                "options": options,
                "neighbors": sorted(tree_neighbors.get(nid, set()), key=int),
            })

        trees_out.append({
            "id": spec["id"],
            "startId": start_id,
            "startCode": spec["startCode"],
            "name": spec["name"],
            "nameRu": spec["nameRu"],
            "nodeCount": len(nodes_out),
            "multiChoiceCount": multi_count,
            "bounds": bounds,
            "nodes": nodes_out,
            "edges": edges,
        })

    return {
        "schemaVersion": SCHEMA_VERSION,
        "gameVersion": GAME_VERSION,
        "league": LEAGUE_NAME,
        "source": SOURCE_BASE_URL,
        "sprites": {
            "skillsSheet": SKILLS_WEBP_REL,
            "skillsSize": {"w": int(skills_meta["w"]), "h": int(skills_meta["h"])},
            "frameSheet": FRAME_WEBP_REL,
            "frameSize": {"w": int(frame_meta["w"]), "h": int(frame_meta["h"])},
            "frames": frames_out,
        },
        "trees": trees_out,
    }


def _check_webp_file(path: Path, label: str) -> list[str]:
    if not path.is_file():
        return [f"{label}: missing file at {path}"]
    header = path.read_bytes()[:12]
    if len(header) < 12 or header[:4] != b"RIFF" or header[8:12] != b"WEBP":
        return [f"{label}: invalid WebP header in {path}"]
    return []


def validate_atlas_payload(
    payload: dict[str, Any],
    *,
    project_root: Path | None = None,
    check_files: bool = False,
    expected_trees: int = 7,
    expected_nodes: int = 281,
    min_multi_choice: int = 48,
) -> list[str]:
    """Offline validator for data/atlas-1.0.json and local WebP sprite files."""
    errors: list[str] = []

    if not isinstance(payload, dict):
        return ["payload must be a JSON object"]

    # Forbidden Russian slang check across entire serialized payload
    serialized_lower = json.dumps(payload, ensure_ascii=False).lower()
    if "джекпот" in serialized_lower:
        errors.append("forbidden term 'джекпот' found in atlas payload")

    sprites = payload.get("sprites")
    if not isinstance(sprites, dict):
        errors.append("missing 'sprites' object")
    else:
        for req_key in ("skillsSheet", "skillsSize", "frameSheet", "frameSize", "frames"):
            if req_key not in sprites:
                errors.append(f"sprites missing required key '{req_key}'")
        if check_files and project_root is not None:
            skills_path = project_root / sprites.get("skillsSheet", "").lstrip("./")
            frame_path = project_root / sprites.get("frameSheet", "").lstrip("./")
            errors.extend(_check_webp_file(skills_path, "skillsSheet"))
            errors.extend(_check_webp_file(frame_path, "frameSheet"))

    trees = payload.get("trees")
    if not isinstance(trees, list):
        return errors + ["missing 'trees' array"]

    if len(trees) != expected_trees:
        errors.append(f"expected {expected_trees} trees, got {len(trees)}")

    total_nodes = 0
    total_multi = 0
    lord_of_pit_checked = False

    for tree in trees:
        tid = tree.get("id", "<unknown>")
        nodes = tree.get("nodes", [])
        edges = tree.get("edges", [])
        start_id = tree.get("startId")
        total_nodes += len(nodes)

        if tree.get("nodeCount") != len(nodes):
            errors.append(f"tree '{tid}': nodeCount ({tree.get('nodeCount')}) != len(nodes) ({len(nodes)})")

        node_map: dict[str, dict[str, Any]] = {}
        for node in nodes:
            nid = str(node.get("id", ""))
            if nid in node_map:
                errors.append(f"tree '{tid}': duplicate node id '{nid}'")
            node_map[nid] = node

            # Check raw markup across all text fields
            texts_to_check: list[tuple[str, str]] = [
                ("name", node.get("name", "")),
                ("nameRu", node.get("nameRu", "")),
            ]
            for s in node.get("stats", []):
                texts_to_check.append(("stats", s))
            for s in node.get("statsRu", []):
                texts_to_check.append(("statsRu", s))
            for opt in node.get("options", []):
                for s in opt.get("stats", []):
                    texts_to_check.append(("option.stats", s))
                for s in opt.get("statsRu", []):
                    texts_to_check.append(("option.statsRu", s))

            for field_name, val in texts_to_check:
                if isinstance(val, str) and _RAW_MARKUP_RE.search(val):
                    errors.append(
                        f"tree '{tid}' node '{nid}' {field_name}: raw markup detected: {val!r}"
                    )

            if node.get("isMultiChoice"):
                total_multi += 1
                opts = node.get("options", [])
                if len(opts) < 2:
                    errors.append(
                        f"tree '{tid}' node '{nid}': multi-choice node must have >= 2 options, got {len(opts)}"
                    )
                for opt in opts:
                    if not opt.get("stats") or not opt.get("statsRu"):
                        errors.append(
                            f"tree '{tid}' node '{nid}' option {opt.get('index')}: empty EN or RU stats"
                        )

            if tid == "abyss" and nid == "35469":
                lord_of_pit_checked = True
                if not node.get("isMultiChoice") or len(node.get("options", [])) != 3:
                    errors.append(
                        f"tree 'abyss' node '35469' (Lord of the Pit): expected isMultiChoice=True and 3 options"
                    )

        # Verify BFS connectivity from startId via node.neighbors
        if start_id not in node_map:
            errors.append(f"tree '{tid}': startId '{start_id}' missing from nodes")
        else:
            visited: set[str] = {start_id}
            q: collections.deque[str] = collections.deque([start_id])
            while q:
                cur = q.popleft()
                for nb in node_map[cur].get("neighbors", []):
                    if nb in node_map and nb not in visited:
                        visited.add(nb)
                        q.append(nb)
            if len(visited) != len(node_map):
                unreachable = sorted(set(node_map) - visited)
                errors.append(
                    f"tree '{tid}': BFS reachability failed — {len(unreachable)} unreachable nodes: {unreachable[:5]}"
                )

        # Verify edge uniqueness and arc endpoint geometry (< 2.5px error)
        seen_edge_keys: set[tuple[str, str]] = set()
        for edge in edges:
            u = str(edge.get("from", ""))
            v = str(edge.get("to", ""))
            ekey = (min(u, v), max(u, v))
            if ekey in seen_edge_keys:
                errors.append(f"tree '{tid}': duplicate edge {u}-{v}")
            seen_edge_keys.add(ekey)

            if u not in node_map or v not in node_map:
                errors.append(f"tree '{tid}': edge {u}-{v} references missing node")
                continue

            if edge.get("type") == "arc":
                r = float(edge["r"])
                cx = float(edge["cx"])
                cy = float(edge["cy"])
                x1, y1 = float(node_map[u]["x"]), float(node_map[u]["y"])
                x2, y2 = float(node_map[v]["x"]), float(node_map[v]["y"])
                err1 = abs(math.hypot(x1 - cx, y1 - cy) - r)
                err2 = abs(math.hypot(x2 - cx, y2 - cy) - r)
                if err1 >= ARC_ENDPOINT_TOLERANCE_PX or err2 >= ARC_ENDPOINT_TOLERANCE_PX:
                    errors.append(
                        f"tree '{tid}': arc edge {u}-{v} endpoint mismatch "
                        f"(err1={err1:.2f}px, err2={err2:.2f}px, tol={ARC_ENDPOINT_TOLERANCE_PX}px)"
                    )

    if total_nodes != expected_nodes:
        errors.append(f"expected {expected_nodes} total nodes, got {total_nodes}")

    if total_multi < min_multi_choice:
        errors.append(f"expected >= {min_multi_choice} multi-choice nodes, got {total_multi}")

    if expected_trees == 7 and not lord_of_pit_checked:
        errors.append("node '35469' (Lord of the Pit) not found in 'abyss' tree")

    return errors


def _fetch_bytes(url: str, timeout: int = 30, retries: int = 3) -> bytes:
    last_exc: Exception | None = None
    for attempt in range(1, retries + 1):
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "poe2-field-guide/1.0 (+atlas-builder)"},
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                if resp.status != 200:
                    raise urllib.error.HTTPError(url, resp.status, "Non-200 status", resp.headers, None)
                return resp.read()
        except Exception as exc:
            last_exc = exc
            if attempt < retries:
                time.sleep(attempt * 1.0)
    raise RuntimeError(f"Failed to fetch {url} after {retries} attempts: {last_exc}")


def _write_bytes_atomic(target: Path, data: bytes) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".tmp", dir=str(target.parent))
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        os.replace(tmp_name, target)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def run_fetch(output_path: Path = DEFAULT_OUTPUT_PATH, assets_dir: Path = DEFAULT_ASSETS_DIR) -> int:
    print(f"Fetching EN JSON: {EN_JSON_URL}")
    raw_en = json.loads(_fetch_bytes(EN_JSON_URL).decode("utf-8"))

    print(f"Fetching RU JSON: {RU_JSON_URL}")
    raw_ru = json.loads(_fetch_bytes(RU_JSON_URL).decode("utf-8"))

    print(f"Fetching skills sprite: {SKILLS_WEBP_URL}")
    skills_bytes = _fetch_bytes(SKILLS_WEBP_URL)
    _write_bytes_atomic(assets_dir / "atlas-skills-4.webp", skills_bytes)

    print(f"Fetching frame sprite: {FRAME_WEBP_URL}")
    frame_bytes = _fetch_bytes(FRAME_WEBP_URL)
    _write_bytes_atomic(assets_dir / "atlas-frame-4.webp", frame_bytes)

    payload = build_atlas_dataset(raw_en, raw_ru)
    errors = validate_atlas_payload(payload, project_root=PROJECT_ROOT, check_files=True)
    if errors:
        print(f"FAIL: built dataset failed validation ({len(errors)} error(s)):")
        for err in errors[:20]:
            print(f"  - {err}")
        return 1

    encoded = (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    _write_bytes_atomic(output_path, encoded)

    total_nodes = sum(t["nodeCount"] for t in payload["trees"])
    total_multi = sum(t["multiChoiceCount"] for t in payload["trees"])
    print(
        f"OK: wrote {output_path} ({len(encoded):,} bytes) — "
        f"{len(payload['trees'])} trees, {total_nodes} nodes, {total_multi} multi-choice nodes."
    )
    return 0


def run_check(output_path: Path = DEFAULT_OUTPUT_PATH) -> int:
    if not output_path.is_file():
        print(f"FAIL: {output_path} does not exist.")
        return 1
    payload = json.loads(output_path.read_text(encoding="utf-8"))
    errors = validate_atlas_payload(payload, project_root=PROJECT_ROOT, check_files=True)
    if errors:
        print(f"FAIL: {len(errors)} validation error(s) in {output_path}:")
        for err in errors[:30]:
            print(f"  - {err}")
        return 1

    total_nodes = sum(t["nodeCount"] for t in payload["trees"])
    total_multi = sum(t["multiChoiceCount"] for t in payload["trees"])
    total_arcs = sum(1 for t in payload["trees"] for e in t["edges"] if e["type"] == "arc")
    total_lines = sum(1 for t in payload["trees"] for e in t["edges"] if e["type"] == "line")
    print(
        f"PASS: {output_path.name} valid — {len(payload['trees'])} trees, "
        f"{total_nodes} nodes, {total_multi} multi-choice, {total_arcs} arcs, {total_lines} lines."
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Fetch, build, and validate PoE 2 1.0 Atlas Passive Trees dataset."
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--fetch", action="store_true", help="Fetch from poe2db.tw and build data/atlas-1.0.json + sprites.")
    group.add_argument("--check", action="store_true", help="Run offline validation on data/atlas-1.0.json + sprites.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH, help="Output JSON path.")
    parser.add_argument("--assets-dir", type=Path, default=DEFAULT_ASSETS_DIR, help="Output atlas sprites directory.")
    args = parser.parse_args(argv)

    if args.fetch:
        return run_fetch(output_path=args.output, assets_dir=args.assets_dir)
    return run_check(output_path=args.output)


if __name__ == "__main__":
    sys.exit(main())
