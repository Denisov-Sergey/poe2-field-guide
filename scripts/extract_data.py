#!/usr/bin/env python3
"""
Extract and prepare static assets and JSON data for poe2-field-guide.
Run with: python scripts/extract_data.py --brain-dir <path> --source-dir <path>
"""
import argparse
import json
import os
import re
import shutil
from pathlib import Path
from PIL import Image


PROJECT_ROOT = Path(__file__).resolve().parent.parent


def copy_icons(icons_src: Path, icons_dst: Path) -> int:
    icons_dst.mkdir(parents=True, exist_ok=True)
    count = 0
    for p in sorted(icons_src.glob("*.png")):
        shutil.copy2(p, icons_dst / p.name)
        count += 1
    return count


def copy_and_optimize_art(brain_dir: Path, art_dst: Path) -> dict:
    art_dst.mkdir(parents=True, exist_ok=True)
    report = {}

    shutil.copy2(
        brain_dir / "dark_fantasy_parchment_bg_1798563705847.jpg",
        art_dst / "parchment-bg.jpg",
    )
    shutil.copy2(
        brain_dir / "alchemy_blacksmith_vignette_1798563705237.jpg",
        art_dst / "header-vignette.jpg",
    )
    report["parchment-bg.jpg"] = (art_dst / "parchment-bg.jpg").stat().st_size
    report["header-vignette.jpg"] = (art_dst / "header-vignette.jpg").stat().st_size

    for src_name, dst_name in [
        ("poe2_guide_page1.png", "guide-page1.png"),
        ("poe2_guide_page2.png", "guide-page2.png"),
    ]:
        src_path = brain_dir / src_name
        dst_path = art_dst / dst_name
        with Image.open(src_path) as img:
            w, h = img.size
            # Downscale from 2x HiDPI (~2720px) to 1600px width for crisp web PNG <= 2.5 MB
            target_w = 1600
            if w > target_w:
                new_h = int(round(h * (target_w / w)))
                img_resized = img.resize((target_w, new_h), Image.Resampling.LANCZOS)
            else:
                img_resized = img.copy()
            img_resized.save(dst_path, format="PNG", optimize=True, compress_level=9)
            size = dst_path.stat().st_size
            # If still > 2.4 MB, gently reduce width to 1360px
            if size > 2_450_000:
                target_w2 = 1360
                new_h2 = int(round(h * (target_w2 / w)))
                img_resized2 = img.resize((target_w2, new_h2), Image.Resampling.LANCZOS)
                img_resized2.save(dst_path, format="PNG", optimize=True, compress_level=9)
                size = dst_path.stat().st_size
            report[dst_name] = {
                "orig_dims": f"{w}x{h}",
                "final_size_bytes": size,
                "final_size_mb": round(size / (1024 * 1024), 2),
            }
    return report


def extract_uniques(atlas_html_path: Path, uniques_dst: Path) -> dict:
    text = atlas_html_path.read_text(encoding="utf-8")
    m = re.search(r"const\s+UNIQUES_DATA\s*=\s*(\{.*?\});\s*\n", text, flags=re.S)
    if not m:
        raise RuntimeError("Could not locate UNIQUES_DATA in atlas helper HTML")
    data = json.loads(m.group(1))
    # Clean metadata if any local paths exist
    if isinstance(data, dict):
        items = data.get("items", [])
        out = {
            "meta": {
                "league": "Conquerors of Wraeclast (1.0)",
                "snapshotDate": data.get("snapshotDate", "2026-12-21"),
                "rates": data.get("rates", {"divToChaos": 24.62, "divToEx": 314.1}),
                "totalCount": len(items),
            },
            "items": items,
        }
    elif isinstance(data, list):
        out = {
            "meta": {
                "league": "Conquerors of Wraeclast (1.0)",
                "snapshotDate": "2026-12-21",
                "totalCount": len(data),
            },
            "items": data,
        }
    else:
        raise RuntimeError("Unexpected UNIQUES_DATA format")

    uniques_dst.parent.mkdir(parents=True, exist_ok=True)
    uniques_dst.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sample_keys = list(out["items"][0].keys()) if out["items"] else []
    return {"count": len(out["items"]), "sample_keys": sample_keys}


def build_crafting_json(ev_src: Path, crafting_dst: Path) -> dict:
    raw = json.loads(ev_src.read_text(encoding="utf-8"))
    recipes_raw = raw["recipes"]

    # Build clean client-side EV model JSON with explicit formulas & buckets
    r3 = recipes_raw["recipe_3_massive_mitts"]
    r4 = recipes_raw["recipe_4_sandsworn_sandals"]["approach_4b_finish_base"]
    r2 = recipes_raw["recipe_2_budget_ring"]
    r1 = recipes_raw["recipe_1_solar_amulet"]

    ninja_rates = raw["poe_ninja_live_prices"]["rates_per_div"]
    ninja_sel = raw["poe_ninja_live_prices"]["selected"]
    fetched_utc = raw["meta"]["fetched_at_utc"]
    snapshot_iso = fetched_utc[:10]
    y, m, d = snapshot_iso.split("-")
    snapshot_ru = f"{d}.{m}.{y}"
    snapshot_short = f"{d}.{m}"

    div_to_ex = ninja_rates["exalted"]
    div_to_chaos = ninja_rates["chaos"]
    omen_of_light_div = ninja_sel["omens"]["omen-of-light"]

    r3c = r3["cost_breakdown_div"]
    r3_cur = round(r3c["total"] - r3c["base_2s"], 3)
    r3_m50 = r3["mixed_pool_sensitivity"]["mixed_50pct_chaos"]["stress_test"]["base"]["ev_profit_div"]
    r3_m58 = r3["mixed_pool_sensitivity"]["mixed_58pct_chaos"]["stress_test"]["base"]["ev_profit_div"]

    r4c = r4["cost_breakdown_div"]
    r4_cur = round(r4c["total"] - r4c["ready_prefix_base"], 3)

    r2c = r2["cost_breakdown_div"]
    r2_cur = round(r2c["total_with_sovereign"] - r2c["base"], 3)

    r1_ana5 = r1["analytical_stop_any5"]
    r1_ana4 = r1["analytical_roll_over_trap_4_liquid"]
    r1_cat = r1["catalyst_cost_audit_div"]
    r1_cur = round(r1["stress_test"]["base"]["mean_cost_div"] - r1["assumed_base_price_div"], 3)

    crafting_data = {
        "meta": {
            "league": "Conquerors of Wraeclast",
            "patch": "1.0.1.1",
            "generated": fetched_utc,
            "snapshotDate": snapshot_iso,
            "rates": {
                "divToEx": div_to_ex,
                "divToChaos": div_to_chaos,
                "headhunterDiv": ninja_sel["uniques"]["Headhunter"]["primaryValue_div"],
                "omenOfLightDiv": omen_of_light_div,
                "essenceOfHorrorDiv": ninja_sel["essences"]["essence-of-horror"],
            },
            "simulations": {
                "monteCarloAttempts": raw["meta"]["n_mc"],
                "bankrollSeries": raw["meta"]["n_bankroll_series"],
            },
            "sources": [
                "beta.craftofexile.com (1.0.1.1 confirmed GGG weights)",
                f"poe.ninja (Conquerors of Wraeclast {snapshot_ru})",
                "PoB2 Community ModItem.lua / ModVeiled.lua",
                f"poe2db.tw ({snapshot_ru} live item & omen rules)",
            ],
        },
        "marketMultipliers": {
            "base": {
                "label": f"База (рынок {snapshot_short})",
                "desc": f"Текущие средние цены продаж по poe.ninja (1 Div = {div_to_chaos:.2f} Chaos)",
                "midMult": 1.0,
                "goodMult": 1.0,
            },
            "pessimistic": {
                "label": "Пессимист (-30% / -50%)",
                "desc": "Обвал рынка: -50% на середняки и -30% на хорошие/топ-проки",
                "midMult": 0.5,
                "goodMult": 0.7,
            },
            "optimistic": {
                "label": "Оптимист (+15% / +30%)",
                "desc": "Пик спроса выходного дня: +15% на середняки и +30% на топ-проки",
                "midMult": 1.15,
                "goodMult": 1.3,
            },
        },
        "recipes": {
            "gloves": {
                "id": "gloves",
                "rank": 1,
                "name": "Перчатки 2S Massive Mitts",
                "shortName": "Перчатки 2S (Horror + Rib)",
                "subtitle": "Essence of Horror + Dextral Necromancy + Preserved Rib (БЕЗ Liege!)",
                "icon": "./assets/icons/massive-mitts.png",
                "defaultBasePrice": 1.0,
                "minBasePrice": 0.2,
                "maxBasePrice": 8.0,
                "stepBasePrice": 0.1,
                "craftCurrencyCost": r3_cur,
                "currencyNote": (
                    f"Horror ({r3c['essence_of_horror']:.2f}d) + Dextral Cryst ({r3c['omen_dextral_crystallisation']:.3f}d) + "
                    f"Dextral Necro ({r3c['omen_dextral_necromancy']:.3f}d) + Preserved Rib ({r3c['preserved_rib']:.3f}d) + "
                    f"Greater Exalt x4 (~{r3c['greater_exalt_x4_plus_setup']:.2f}d) = ~{r3_cur:.2f}d "
                    f"(чистый пул 3/8 = 82.1% Chaos; при примеси базовых 50–58% EV {r3_m50:+.2f}..{r3_m58:+.2f}d)"
                ),
                "recommendedBankroll": {
                    "base": r3["stress_test_pure_veiled_82pct"]["base"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                    "pessimistic": r3["stress_test_pure_veiled_82pct"]["pessimistic"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                    "optimistic": r3["stress_test_pure_veiled_82pct"]["optimistic"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                },
                "pLoss10": {
                    "base": r3["stress_test_pure_veiled_82pct"]["base"]["bankroll"]["series_10"]["p_loss_pct"],
                    "pessimistic": r3["stress_test_pure_veiled_82pct"]["pessimistic"]["bankroll"]["series_10"]["p_loss_pct"],
                    "optimistic": r3["stress_test_pure_veiled_82pct"]["optimistic"]["bankroll"]["series_10"]["p_loss_pct"],
                },
                "buckets": [
                    {"key": "brick", "label": "Брик (0d)", "kind": "brick", "prob": r3["buckets_pure_veiled_82pct"]["brick"]["prob"], "basePrice": 0.0},
                    {"key": "mid", "label": "Слив середняка", "kind": "mid", "prob": r3["buckets_pure_veiled_82pct"]["failed_liquid_mid"]["prob"], "basePrice": 5.5},
                    {"key": "good", "label": "Хорошие (+2 / AS)", "kind": "good", "prob": r3["buckets_pure_veiled_82pct"]["good_gloves"]["prob"], "basePrice": 28.0},
                    {"key": "top", "label": "Джекпот (BiS)", "kind": "top", "prob": r3["buckets_pure_veiled_82pct"]["top_jackpot"]["prob"], "basePrice": 110.0},
                ],
            },
            "boots": {
                "id": "boots",
                "rank": 2,
                "name": "Ботинки Sandsworn Sandals (4B)",
                "shortName": "Ботинки ES (Safe Horror + Rib)",
                "subtitle": "Готовые префиксы 30–35% MS + ES → Safe Horror + Preserved Rib (БЕЗ Sovereign!)",
                "icon": "./assets/icons/sandsworn-sandals.png",
                "defaultBasePrice": 10.0,
                "minBasePrice": 4.0,
                "maxBasePrice": 18.0,
                "stepBasePrice": 0.5,
                "craftCurrencyCost": r4_cur,
                "currencyNote": (
                    f"Dextral Cryst ({r4c['omen_dextral_crystallisation']:.3f}d) + Horror ({r4c['essence_of_horror']:.2f}d) + "
                    f"Dextral Necro ({r4c['omen_dextral_necromancy']:.3f}d) + Preserved Rib ({r4c['preserved_rib']:.3f}d) + "
                    f"Greater Exalt ({r4c['greater_exalt']:.3f}d) = ~{r4_cur:.2f}d (пул 15 суффиксов: 51.6% Chaos / 63.7% Chaos+CB)"
                ),
                "recommendedBankroll": {
                    "base": r4["stress_test"]["base"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                    "pessimistic": r4["stress_test"]["pessimistic"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                    "optimistic": r4["stress_test"]["optimistic"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                },
                "pLoss10": {
                    "base": r4["stress_test"]["base"]["bankroll"]["series_10"]["p_loss_pct"],
                    "pessimistic": r4["stress_test"]["pessimistic"]["bankroll"]["series_10"]["p_loss_pct"],
                    "optimistic": r4["stress_test"]["optimistic"]["bankroll"]["series_10"]["p_loss_pct"],
                },
                "buckets": [
                    {"key": "brick", "label": "Слив в лёгкий минус", "kind": "mid", "prob": r4["buckets"]["failed_salvage_loss"]["prob"], "basePrice": 9.5},
                    {"key": "mid", "label": "Середняк (+Chaos / CB)", "kind": "mid", "prob": r4["buckets"]["mid_small_profit"]["prob"], "basePrice": 14.5},
                    {"key": "good", "label": "Хорошие (+Chaos + Res)", "kind": "good", "prob": r4["buckets"]["good_boots"]["prob"], "basePrice": 21.0},
                    {"key": "top", "label": "Топ (T1 Res/Int)", "kind": "top", "prob": r4["buckets"]["top_jackpot"]["prob"], "basePrice": 32.0},
                ],
            },
            "rings": {
                "id": "rings",
                "rank": 3,
                "name": "Кольца Prismatic / Gold Ring",
                "shortName": "Кольца (Flesh x4 + Sinistral)",
                "subtitle": "Flesh Catalyst x4 + Sinistral Exaltation + Sovereign (1 Ulaman слот из 3 = 54.7% Chaos)",
                "icon": "./assets/icons/prismatic-ring.png",
                "defaultBasePrice": 1.5,
                "minBasePrice": 0.2,
                "maxBasePrice": 5.0,
                "stepBasePrice": 0.1,
                "craftCurrencyCost": r2_cur,
                "currencyNote": (
                    f"Flesh x4 ({r2c['flesh_catalyst_x4']:.3f}d) + Catalysing ({r2c['omen_catalysing_exaltation']:.3f}d) + "
                    f"Sinistral Ex ({r2c['omen_sinistral_exaltation']:.3f}d) + Greater Ex x2 ({r2c['greater_exalt_x2']:.3f}d) + "
                    f"Dextral Necro ({r2c['omen_dextral_necromancy']:.3f}d) + Sovereign ({r2c['omen_sovereign_optional']:.3f}d) + "
                    f"Collarbone ({r2c['preserved_collarbone']:.3f}d) = ~{r2_cur:.2f}d"
                ),
                "recommendedBankroll": {
                    "base": r2["stress_test_with_sovereign"]["base"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                    "pessimistic": r2["stress_test_with_sovereign"]["pessimistic"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                    "optimistic": r2["stress_test_with_sovereign"]["optimistic"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                },
                "pLoss10": {
                    "base": r2["stress_test_with_sovereign"]["base"]["bankroll"]["series_10"]["p_loss_pct"],
                    "pessimistic": r2["stress_test_with_sovereign"]["pessimistic"]["bankroll"]["series_10"]["p_loss_pct"],
                    "optimistic": r2["stress_test_with_sovereign"]["optimistic"]["bankroll"]["series_10"]["p_loss_pct"],
                },
                "buckets": [
                    {"key": "brick", "label": "Брик (0d)", "kind": "brick", "prob": r2["buckets_with_sovereign"]["brick"]["prob"], "basePrice": 0.0},
                    {"key": "mid", "label": "Слив середняка", "kind": "mid", "prob": r2["buckets_with_sovereign"]["failed_liquid_mid"]["prob"], "basePrice": 3.0},
                    {"key": "good", "label": "Хорошее (2 флэта + Life)", "kind": "good", "prob": r2["buckets_with_sovereign"]["good_ring"]["prob"], "basePrice": 16.0},
                    {"key": "top", "label": "Джекпот (T1–T2 + Chaos)", "kind": "top", "prob": r2["buckets_with_sovereign"]["top_jackpot"]["prob"], "basePrice": 45.0},
                ],
            },
            "amulets": {
                "id": "amulets",
                "rank": 4,
                "name": "Амулет Solar Amulet (ilvl 75)",
                "shortName": "Амулеты (+3 → +4 Breach)",
                "subtitle": f"Fractured T1 Spirit + Chaos Spam ({div_to_chaos:.2f}c/d) → +4 Melee/Spell/Minion (20 катализаторов; Proj остаётся +3!)",
                "icon": "./assets/icons/solar-amulet.png",
                "defaultBasePrice": 10.0,
                "minBasePrice": 3.0,
                "maxBasePrice": 22.0,
                "stepBasePrice": 0.5,
                "craftCurrencyCost": r1_cur,
                "currencyNote": (
                    f"Ср. 323 Chaos ({r1_ana5['mean_chaos_cost_div']:.2f}d по {div_to_chaos:.2f}c/d; "
                    f"404 Chaos = {r1_ana4['mean_chaos_cost_div']:.2f}d без Trap) + финиш Breach + 20× катализаторов "
                    f"(Reaver 20×={r1_cat['reaver_20x']:.2f}d / Sibilant 20×={r1_cat['sibilant_20x']:.2f}d / "
                    f"Necrotic 20×={r1_cat['necrotic_20x']:.2f}d; взвеш. финиш ~{r1_ana5['mean_finish_cost_div']:.2f}d) = ~{r1_cur:.2f}d"
                ),
                "recommendedBankroll": {
                    "base": r1["stress_test"]["base"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                    "pessimistic": r1["stress_test"]["pessimistic"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                    "optimistic": r1["stress_test"]["optimistic"]["bankroll"]["series_10"]["recommended_bankroll_div"],
                },
                "pLoss10": {
                    "base": r1["stress_test"]["base"]["bankroll"]["series_10"]["p_loss_pct"],
                    "pessimistic": r1["stress_test"]["pessimistic"]["bankroll"]["series_10"]["p_loss_pct"],
                    "optimistic": r1["stress_test"]["optimistic"]["bankroll"]["series_10"]["p_loss_pct"],
                },
                "chaosSpamModel": {
                    "meanChaosCostDiv": r1_ana5["mean_chaos_cost_div"],
                    "meanChaosClicks": r1_ana5["mean_chaos_clicks"],
                    "chaosPriceDiv": r1_ana5["chaos_price_div"],
                },
                "buckets": [
                    {"key": "brick", "label": "Слив +3 Trap (сырой)", "kind": "mid", "prob": r1["buckets"]["off_target_trap"]["prob"], "basePrice": 16.0, "finishCost": r1_cat["finish_trap"]},
                    {"key": "mid", "label": "+3 Projectile (без +4)", "kind": "mid", "prob": r1["buckets"]["proj_plus3_only"]["prob"], "basePrice": 36.0, "finishCost": r1_cat["finish_proj"]},
                    {"key": "mid", "label": "+4 Minion (20× Necrotic)", "kind": "mid", "prob": r1["buckets"]["minion_plus4"]["prob"], "basePrice": 38.0, "finishCost": r1_cat["finish_minion_20x"]},
                    {"key": "good", "label": "+4 Melee (20× Reaver) / +4 Spell (20× Sibilant)", "kind": "good", "prob": r1["buckets"]["melee_spell_plus4_good"]["prob"], "basePrice": 48.0, "finishCost": r1_cat["finish_melee_spell_20x"]},
                    {"key": "top", "label": "Топ +4 Melee/Spell + T1 Life/Crit", "kind": "top", "prob": r1["buckets"]["melee_spell_plus4_top"]["prob"], "basePrice": 72.0, "finishCost": r1_cat["finish_melee_spell_20x"]},
                ],
            },
        },
    }

    crafting_dst.parent.mkdir(parents=True, exist_ok=True)
    crafting_dst.write_text(json.dumps(crafting_data, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"recipes": list(crafting_data["recipes"].keys())}


def patch_atlas_helper(src_html: Path, dst_html: Path) -> dict:
    html = src_html.read_text(encoding="utf-8")
    new_tw = "https://cdn.tailwindcss.com"
    cdn_rx = re.compile(r"https://www\.gstatic\.com/[^\s\"']+tailwindcss[^\s\"']*")
    html, replaced_count = cdn_rx.subn(new_tw, html)
    replaced = replaced_count > 0

    # Inject compact portal navigation bar right after <body>
    portal_bar = """
  <!-- PoE 2 Field Guide Portal Bar -->
  <nav aria-label="Навигация портала PoE 2 Field Guide" style="position:sticky;top:0;z-index:1000;background:#1a130e;border-bottom:2px solid #8a6432;padding:8px 16px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;font-family:Georgia, 'Segoe UI', serif;box-shadow:0 4px 14px rgba(0,0,0,0.45);">
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
      <a href="./index.html" style="color:#f0d69b;text-decoration:none;font-weight:700;font-size:14px;letter-spacing:0.02em;display:inline-flex;align-items:center;gap:6px;">
        <span style="color:#c89643;">&#8592;</span> PoE 2 Field Guide
      </a>
      <span style="color:#5c4530;">|</span>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-family:'Segoe UI',system-ui,sans-serif;font-size:13px;">
        <a href="./index.html" style="color:#d6c7b2;text-decoration:none;padding:4px 9px;border-radius:6px;border:1px solid transparent;">Главная</a>
        <a href="./crafting.html" style="color:#d6c7b2;text-decoration:none;padding:4px 9px;border-radius:6px;border:1px solid transparent;">Крафт 1.0.1</a>
        <a href="./farming.html" style="color:#d6c7b2;text-decoration:none;padding:4px 9px;border-radius:6px;border:1px solid transparent;">Фарм и Атлас</a>
        <a href="./uniques.html" style="color:#d6c7b2;text-decoration:none;padding:4px 9px;border-radius:6px;border:1px solid transparent;">152 Уника</a>
        <a href="./atlas-helper.html" style="color:#1a130e;background:#d8a956;font-weight:600;text-decoration:none;padding:4px 10px;border-radius:6px;">Atlas Helper</a>
      </div>
    </div>
    <span style="font-family:'Segoe UI',system-ui,sans-serif;font-size:12px;color:#b89c78;background:rgba(216,169,86,0.12);border:1px solid rgba(216,169,86,0.35);padding:3px 9px;border-radius:999px;">Лига: 1.0 Conquerors of Wraeclast</span>
  </nav>
"""
    if "<!-- PoE 2 Field Guide Portal Bar -->" not in html:
        html = re.sub(r"(<body[^>]*>)", r"\1" + portal_bar, html, count=1)

    dst_html.write_text(html, encoding="utf-8")
    return {"tailwind_replaced": replaced, "size_bytes": dst_html.stat().st_size}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--brain-dir", required=True)
    parser.add_argument("--source-dir", default=None)
    parser.add_argument(
        "--crafting-only",
        action="store_true",
        help="Regenerate only data/crafting.json from poe2_yt_ev_v2_out.json without touching art/uniques/atlas-helper.",
    )
    args = parser.parse_args()

    brain_dir = Path(args.brain_dir)
    crafting_report = build_crafting_json(
        brain_dir / "scratch" / "poe2_yt_ev_v2_out.json",
        PROJECT_ROOT / "data" / "crafting.json",
    )

    if args.crafting_only:
        print(json.dumps({"crafting": crafting_report}, ensure_ascii=False, indent=2))
        return

    if not args.source_dir:
        parser.error("--source-dir is required unless --crafting-only is set")

    source_dir = Path(args.source_dir)

    icons_count = copy_icons(brain_dir / "scratch" / "icons", PROJECT_ROOT / "assets" / "icons")
    art_report = copy_and_optimize_art(brain_dir, PROJECT_ROOT / "assets" / "art")
    uniques_report = extract_uniques(
        source_dir / "assets" / "poe2-1-0-atlas-helper.html",
        PROJECT_ROOT / "data" / "uniques.json",
    )
    atlas_report = patch_atlas_helper(
        source_dir / "assets" / "poe2-1-0-atlas-helper.html",
        PROJECT_ROOT / "atlas-helper.html",
    )

    print(json.dumps({
        "icons_copied": icons_count,
        "art": art_report,
        "uniques": uniques_report,
        "crafting": crafting_report,
        "atlas_helper": atlas_report,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
