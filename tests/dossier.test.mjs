import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizeSearch,
  filterDossiers,
  filterMods,
  resolveDossierLink
} from "../assets/js/dossier-engine.js";

const FIXTURE_DOSSIERS = [
  {
    id: "jewels-emerald-sapphire-ruby",
    legacyIds: ["jewel-emerald-craft", "jewel-sapphire-es"],
    title: "Самоцветы (Emerald / Sapphire / Ruby)",
    titleEn: "Jewels — Emerald, Sapphire, Ruby",
    category: "jewels",
    budgetTier: "low",
    budgetLabel: "До 15 Div",
    status: "active",
    summary: "Конвейерные самоцветы с переработкой 3-в-1 на станке.",
    searchTags: ["самоцветы", "emerald", "sapphire", "ruby", "reforging"],
    subTabs: [
      { id: "emerald", label: "Emerald", icon: "./assets/icons/emerald.png", summary: "Dex / Crit" },
      { id: "sapphire", label: "Sapphire", icon: "./assets/icons/sapphire.png", summary: "Int / ES" }
    ],
    mods: [
      {
        subTab: "emerald",
        slot: "prefix",
        tier: "S",
        en: "12–15% increased Attack Speed with Bows",
        ru: "Увеличение скорости атаки луками",
        who: "Deadeye / Pathfinder",
        ilvl: null
      },
      {
        subTab: "sapphire",
        slot: "prefix",
        tier: "S",
        en: "15–20% increased Maximum Energy Shield",
        ru: "Увеличение максимума энергетического щита",
        who: "Stormweaver / Chronomancer",
        ilvl: null
      },
      {
        subTab: null,
        slot: "suffix",
        tier: "A",
        en: "+12–15% to Critical Damage Bonus",
        ru: "Бонус критического урона",
        who: "Любой крит-билд",
        ilvl: null
      },
      {
        subTab: null,
        slot: "corrupted",
        tier: "S",
        en: "Corrupted Blood cannot be inflicted on you",
        ru: "Иммунитет к осквернённой крови",
        who: "Все эндгейм-билды",
        ilvl: null
      }
    ],
    paths: [
      { id: "alt-regal", title: "Альт-спам + Regal и Reforging 3-в-1" },
      { id: "vaal-corrupt", title: "Vaal Orb на имплисит осквернения" }
    ]
  },
  {
    id: "gloves-massive-mitts",
    legacyIds: ["gloves-2s-horror"],
    title: "Перчатки 2S (Massive Mitts)",
    titleEn: "2S Massive Mitts Gloves",
    category: "gloves",
    budgetTier: "mid",
    budgetLabel: "30–70 Div",
    status: "caution",
    summary: "Перчатки через Essence of Horror и Колодец Душ.",
    searchTags: ["перчатки", "massive mitts", "horror", "лёгкий"],
    mods: [
      {
        subTab: null,
        slot: "suffix",
        tier: "S",
        en: "+2 to Level of all Melee Skills",
        ru: "+2 к уровню умений ближнего боя",
        who: "Titan / Warbringer",
        ilvl: "82+"
      }
    ],
    paths: [
      { id: "horror-rib", title: "Essence of Horror + Preserved Rib" }
    ]
  },
  {
    id: "amulets-breach-plus4",
    legacyIds: ["amulet-plus3-to-plus4"],
    title: "Амулеты +3 → +4 Breach",
    titleEn: "Breach Amulets +4",
    category: "amulets",
    budgetTier: "high",
    budgetLabel: "120+ Div",
    status: "hypothesis",
    summary: "Хай-энд докрафт амулетов на +4 к уровню умений.",
    searchTags: ["амулет", "breach", "+4", "spirit"],
    mods: [
      {
        subTab: null,
        slot: "prefix",
        tier: "S",
        en: "+3 to Level of all Projectile Skills",
        ru: "+3 к уровню умений снарядов",
        who: "Deadeye / Ranger",
        ilvl: "81+"
      }
    ],
    paths: [
      { id: "breach-sanctify", title: "Breach Catalyst + Sanctify" }
    ]
  }
];

test("normalizeSearch trims, lowercases, and folds ё to е", () => {
  assert.equal(normalizeSearch("  Лёгкий КРАФТ Ёж  "), "легкий крафт еж");
  assert.equal(normalizeSearch(null), "");
  assert.equal(normalizeSearch(undefined), "");
});

test("filterDossiers filters by category, budgetTier, and status", () => {
  const byCat = filterDossiers(FIXTURE_DOSSIERS, { category: "gloves" });
  assert.deepEqual(byCat.map((d) => d.id), ["gloves-massive-mitts"]);

  const byBudget = filterDossiers(FIXTURE_DOSSIERS, { budgetTier: "high" });
  assert.deepEqual(byBudget.map((d) => d.id), ["amulets-breach-plus4"]);

  const byStatus = filterDossiers(FIXTURE_DOSSIERS, { status: "active" });
  assert.deepEqual(byStatus.map((d) => d.id), ["jewels-emerald-sapphire-ruby"]);

  const combined = filterDossiers(FIXTURE_DOSSIERS, {
    category: "all",
    budgetTier: "mid",
    status: "caution"
  });
  assert.deepEqual(combined.map((d) => d.id), ["gloves-massive-mitts"]);
});

test("filterDossiers matches query across title, titleEn, summary, searchTags, mods (EN/RU), and paths", () => {
  assert.deepEqual(
    filterDossiers(FIXTURE_DOSSIERS, { query: "лёгкий" }).map((d) => d.id),
    ["gloves-massive-mitts"]
  );
  assert.deepEqual(
    filterDossiers(FIXTURE_DOSSIERS, { query: "легкий" }).map((d) => d.id),
    ["gloves-massive-mitts"]
  );
  assert.deepEqual(
    filterDossiers(FIXTURE_DOSSIERS, { query: "Energy Shield" }).map((d) => d.id),
    ["jewels-emerald-sapphire-ruby"]
  );
  assert.deepEqual(
    filterDossiers(FIXTURE_DOSSIERS, { query: "оскверненной крови" }).map((d) => d.id),
    ["jewels-emerald-sapphire-ruby"]
  );
  assert.deepEqual(
    filterDossiers(FIXTURE_DOSSIERS, { query: "Sanctify" }).map((d) => d.id),
    ["amulets-breach-plus4"]
  );
  assert.deepEqual(
    filterDossiers(FIXTURE_DOSSIERS, { query: "несуществующий-запрос" }),
    []
  );
});

test("filterMods respects subTab (includes matching subTab and shared subTab === null)", () => {
  const jewelMods = FIXTURE_DOSSIERS[0].mods;
  const emeraldMods = filterMods(jewelMods, { subTab: "emerald", filterMode: "all" });
  assert.equal(emeraldMods.length, 3);
  assert.ok(emeraldMods.some((m) => m.en.includes("Bows")));
  assert.ok(emeraldMods.some((m) => m.en.includes("Critical Damage")));
  assert.ok(emeraldMods.some((m) => m.en.includes("Corrupted Blood")));
  assert.ok(!emeraldMods.some((m) => m.en.includes("Energy Shield")));
});

test("filterMods handles filterMode: all, S, A, prefix, suffix, corrupted, traps", () => {
  const jewelMods = FIXTURE_DOSSIERS[0].mods;

  assert.equal(filterMods(jewelMods, { filterMode: "all" }).length, 4);
  assert.equal(filterMods(jewelMods, { filterMode: "S" }).length, 3);
  assert.equal(filterMods(jewelMods, { filterMode: "A" }).length, 1);
  assert.equal(filterMods(jewelMods, { filterMode: "prefix" }).length, 2);
  assert.equal(filterMods(jewelMods, { filterMode: "suffix" }).length, 1);
  assert.equal(filterMods(jewelMods, { filterMode: "corrupted" }).length, 1);
  assert.deepEqual(filterMods(jewelMods, { filterMode: "traps" }), []);
});

test("filterMods searches across en, ru, and who with ё/е folding", () => {
  const jewelMods = FIXTURE_DOSSIERS[0].mods;

  const byEn = filterMods(jewelMods, { query: "attack speed" });
  assert.equal(byEn.length, 1);
  assert.ok(byEn[0].en.includes("Bows"));

  const byRu = filterMods(jewelMods, { query: "оскверненной" });
  assert.equal(byRu.length, 1);
  assert.equal(byRu[0].slot, "corrupted");

  const byWho = filterMods(jewelMods, { query: "stormweaver" });
  assert.equal(byWho.length, 1);
  assert.equal(byWho[0].subTab, "sapphire");
});

test("resolveDossierLink opens cheatsheet tab when ?tab=cheatsheet", () => {
  const res = resolveDossierLink(FIXTURE_DOSSIERS, "?tab=cheatsheet");
  assert.equal(res.dossier, null);
  assert.equal(res.tab, "cheatsheet");
  assert.equal(res.notFoundId, null);
});

test("resolveDossierLink resolves ?item=<id> directly", () => {
  const res = resolveDossierLink(FIXTURE_DOSSIERS, "?item=gloves-massive-mitts");
  assert.equal(res.dossier?.id, "gloves-massive-mitts");
  assert.equal(res.tab, "dossiers");
  assert.equal(res.notFoundId, null);
});

test("resolveDossierLink maintains backward compatibility with ?recipe=<legacyId>", () => {
  const res = resolveDossierLink(FIXTURE_DOSSIERS, "?recipe=jewel-sapphire-es");
  assert.equal(res.dossier?.id, "jewels-emerald-sapphire-ruby");
  assert.equal(res.tab, "dossiers");
  assert.equal(res.notFoundId, null);
});

test("resolveDossierLink returns notFoundId when item or recipe is missing", () => {
  const resItem = resolveDossierLink(FIXTURE_DOSSIERS, "?item=unknown-item");
  assert.deepEqual(resItem, { dossier: null, tab: "dossiers", notFoundId: "unknown-item" });

  const resLegacy = resolveDossierLink(FIXTURE_DOSSIERS, "?recipe=old-missing-id");
  assert.deepEqual(resLegacy, { dossier: null, tab: "dossiers", notFoundId: "old-missing-id" });
});

test("resolveDossierLink defaults cleanly on empty query string", () => {
  const res = resolveDossierLink(FIXTURE_DOSSIERS, "");
  assert.deepEqual(res, { dossier: null, tab: "dossiers", notFoundId: null });
});

test("engine handles invalid or empty inputs defensively", () => {
  assert.deepEqual(filterDossiers(null, { query: "test" }), []);
  assert.deepEqual(filterMods(null, { filterMode: "S" }), []);
  assert.deepEqual(resolveDossierLink(null, "?item=foo"), {
    dossier: null,
    tab: "dossiers",
    notFoundId: "foo"
  });
});
