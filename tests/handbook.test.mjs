import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  calcOmenThreshold,
  getWizardRecommendation,
  filterForgemarks
} from "../assets/js/handbook.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "handbook.json");
const ICONS_DIR = path.join(ROOT, "assets", "icons");

const handbookData = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
const existingIcons = new Set(fs.readdirSync(ICONS_DIR));

const FORBIDDEN_ICONS = [
  "auric-gold.png",
  "omen-of-sinistral-exaltation.png",
  "omen-of-the-liege.png"
];

test("calcOmenThreshold computes exact ΔV = omenPrice / (hitChancePct / 100)", () => {
  const light25 = calcOmenThreshold({ omenPrice: 21.33, hitChancePct: 25 });
  assert.equal(light25.valid, true);
  assert.equal(light25.thresholdDiv, 85.32);

  const whittling25 = calcOmenThreshold({ omenPrice: 5.94, hitChancePct: 25 });
  assert.equal(whittling25.valid, true);
  assert.equal(whittling25.thresholdDiv, 23.76);

  const halfChance = calcOmenThreshold({ omenPrice: 10, hitChancePct: 50 });
  assert.equal(halfChance.valid, true);
  assert.equal(halfChance.thresholdDiv, 20);
});

test("calcOmenThreshold rejects invalid inputs", () => {
  assert.equal(calcOmenThreshold({ omenPrice: -1, hitChancePct: 25 }).valid, false);
  assert.equal(calcOmenThreshold({ omenPrice: 10, hitChancePct: 0 }).valid, false);
  assert.equal(calcOmenThreshold({ omenPrice: 10, hitChancePct: 120 }).valid, false);
  assert.equal(calcOmenThreshold({ omenPrice: Number.NaN, hitChancePct: 25 }).valid, false);
});

test("getWizardRecommendation returns all 5x4 = 20 combinations and null for unknown", () => {
  const { archetypes, stages, combinations } = handbookData.wizard;
  assert.equal(archetypes.length, 5);
  assert.equal(stages.length, 4);
  assert.equal(combinations.length, 20);

  for (const arch of archetypes) {
    for (const stage of stages) {
      const rec = getWizardRecommendation(combinations, arch.id, stage.id);
      assert.ok(rec, `Missing wizard combination for ${arch.id} x ${stage.id}`);
      assert.ok(rec.title.length > 5);
      assert.ok(Array.isArray(rec.steps) && rec.steps.length >= 3);
      assert.ok(rec.trap && rec.trap.length > 10);
      assert.ok(rec.navigatorLink && rec.navigatorLink.endsWith(".html"));
    }
  }

  assert.equal(getWizardRecommendation(combinations, "unknown", "white"), null);
});

test("filterForgemarks filters by slot category and search query", () => {
  const items = handbookData.forgemarks;
  assert.equal(items.length, 13);

  assert.equal(filterForgemarks(items, { slot: "all", query: "" }).length, 13);
  assert.equal(filterForgemarks(items, { slot: "armour-belts" }).length, 4);
  assert.equal(filterForgemarks(items, { slot: "weapons-quivers" }).length, 3);
  assert.equal(filterForgemarks(items, { slot: "jewellery" }).length, 5);
  assert.equal(filterForgemarks(items, { slot: "jewels" }).length, 1);

  const eldraInArmour = filterForgemarks(items, { slot: "armour-belts", query: "Eldra" });
  assert.equal(eldraInArmour.length, 1);
  assert.equal(eldraInArmour[0].id, "bloodvial-eldra");

  assert.equal(
    items.some((item) => String(item.price || "").includes("0.31–2.26d")),
    false,
    "Forgemarks must not contain placeholder range 0.31–2.26d"
  );

  const bloodvials = filterForgemarks(items, { query: "bloodvial" });
  assert.equal(bloodvials.length, 4);
  assert.ok(bloodvials.every((b) => b.blocksFracture === true && b.limit === "Min Mod Level 65"));

  const scarlet = filterForgemarks(items, { slot: "armour-belts", query: "ilvl 64" });
  assert.equal(scarlet.length, 1);
  assert.equal(scarlet[0].id, "scarlet-hide");
});

test("handbook.json integrity: 4 economy rules, 5 archetypes, 10 myths, 8 guides", () => {
  assert.equal(handbookData.economyRules.length, 4);
  assert.equal(handbookData.archetypes.length, 5);
  assert.equal(handbookData.myths.length, 10);
  assert.equal(handbookData.guides.length, 8);
});

test("security & asset hygiene: 0 forbidden icons, all icons exist, 0 trade2 URLs", () => {
  const rawJson = fs.readFileSync(DATA_PATH, "utf8");
  const rawHtml = fs.readFileSync(path.join(ROOT, "handbook.html"), "utf8");
  const rawJs = fs.readFileSync(path.join(ROOT, "assets", "js", "handbook.js"), "utf8");
  const rawCss = fs.readFileSync(path.join(ROOT, "assets", "css", "handbook.css"), "utf8");

  const combined = [rawJson, rawHtml, rawJs, rawCss].join("\n");

  assert.equal(
    /pathofexile\.com\/trade2/i.test(combined),
    false,
    "Found forbidden trade2 URL"
  );

  for (const forbidden of FORBIDDEN_ICONS) {
    assert.equal(
      combined.includes(forbidden),
      false,
      `Found forbidden icon reference: ${forbidden}`
    );
  }

  const iconMatches = [...combined.matchAll(/assets\/icons\/([a-z0-9_-]+\.png)/gi)];
  assert.ok(iconMatches.length > 0, "Expected icon references in handbook files");
  for (const match of iconMatches) {
    const fileName = match[1];
    assert.ok(
      existingIcons.has(fileName),
      `Referenced icon does not exist in assets/icons/: ${fileName}`
    );
  }
});
