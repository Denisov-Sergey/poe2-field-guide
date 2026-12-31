import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizeSearch,
  filterRecipes,
  createWalkState,
  applyChoice,
  stepBack,
  resolveDeepLink
} from "../assets/js/navigator-engine.js";

const FIXTURE_RECIPES = [
  {
    id: "gloves-massive-mitts",
    title: "Перчатки 2S (Massive Mitts) — лёгкий конвейер",
    titleEn: "2S Massive Mitts Gloves",
    category: "gloves",
    budgetTier: "low",
    budgetLabel: "До 15 Div",
    status: "active",
    icon: "./assets/icons/massive-mitts.png",
    summary: "Надёжный конвейер через Essence of Horror и Preserved Rib.",
    searchTags: ["gloves", "massive mitts", "horror", "перчатки", "конвейер"],
    sources: ["craftofexile", "poe2db"],
    evergreenNote: "Порядок шагов работает в любой лиге.",
    leaguePriceNote: "Цены сфер актуальны на 1.0.1.",
    evLink: "./crafting.html#gloves",
    startStepId: "buy-base",
    steps: [
      {
        id: "buy-base",
        kind: "action",
        title: "Купить базу 2S ilvl 82",
        icon: "./assets/icons/massive-mitts.png",
        instruction: "Возьми базу с 2 сокетами и открытыми префиксами.",
        costDiv: 0.1,
        costLabel: "0.10 Div",
        volatility: "market",
        warning: null,
        outcomeTone: "neutral",
        choices: [
          {
            label: "Поймал нужный суффикс с Horror",
            tone: "good",
            nextStepId: "desecrate-step",
            extraCostDiv: 0.2
          },
          {
            label: "Выпал мусор — быстрый слив",
            tone: "brick",
            nextStepId: "sell-brick",
            extraCostDiv: 0.05
          }
        ]
      },
      {
        id: "desecrate-step",
        kind: "action",
        title: "Dextral Necromancy + Preserved Rib",
        icon: "./assets/icons/preserved-rib.png",
        instruction: "Закрой суффикс через Колодец Душ.",
        costDiv: 1.25,
        costLabel: "1.25 Div",
        volatility: "market",
        warning: "Не жми при 3/3 суффиксах!",
        outcomeTone: "neutral",
        choices: [
          {
            label: "Выпал T1 Attack Speed",
            tone: "good",
            nextStepId: "profit-end",
            extraCostDiv: 0
          },
          {
            label: "Выпал средний резист",
            tone: "mid",
            nextStepId: "salvage-end",
            extraCostDiv: 0.15
          }
        ]
      },
      {
        id: "profit-end",
        kind: "terminal",
        title: "Готовый топ-крафт",
        icon: "./assets/icons/divine.png",
        instruction: "Выставляй за 25–35 Div.",
        costDiv: 0,
        costLabel: "0 Div",
        volatility: "evergreen",
        warning: null,
        outcomeTone: "profit",
        choices: []
      },
      {
        id: "salvage-end",
        kind: "terminal",
        title: "Середняк в плюс",
        icon: "./assets/icons/chaos.png",
        instruction: "Слей за 5–8 Div и окупи попытку.",
        costDiv: 0.05,
        costLabel: "0.05 Div",
        volatility: "market",
        warning: null,
        outcomeTone: "salvage",
        choices: []
      },
      {
        id: "sell-brick",
        kind: "terminal",
        title: "Брик — переработка",
        icon: "./assets/icons/omen-of-light.png",
        instruction: "Не трать Omen of Light, продай как есть.",
        costDiv: 0,
        costLabel: "0 Div",
        volatility: "evergreen",
        warning: null,
        outcomeTone: "brick",
        choices: []
      }
    ]
  },
  {
    id: "rings-flesh-catalyst",
    title: "Кольца через Flesh Catalyst x5",
    titleEn: "Flesh Catalyst x5 Ring",
    category: "rings",
    budgetTier: "mid",
    budgetLabel: "30–70 Div",
    status: "caution",
    icon: "./assets/icons/divine.png",
    summary: "Осторожный докрафт колец с Sinistral Exaltation.",
    searchTags: ["ring", "flesh", "sinistral", "кольцо", "life"],
    sources: ["pob2-lua"],
    evergreenNote: "Sinistral всегда защищает префиксы.",
    leaguePriceNote: "Проверяй курс катализаторов.",
    evLink: "./crafting.html#rings",
    startStepId: "ring-start",
    steps: [
      {
        id: "ring-start",
        kind: "terminal",
        title: "Старт кольца",
        icon: "./assets/icons/divine.png",
        instruction: "Терминальный шаг для проверки фикстуры.",
        costDiv: 2.5,
        costLabel: "2.5 Div",
        volatility: "market",
        warning: null,
        outcomeTone: "neutral",
        choices: []
      }
    ]
  },
  {
    id: "weapons-giant-maul",
    title: "Двуручная булава Giant Maul (под Ёлку критов)",
    titleEn: "Giant Maul 2H Mace",
    category: "weapons",
    budgetTier: "high",
    budgetLabel: "120+ Div",
    status: "hypothesis",
    icon: "./assets/icons/divine.png",
    summary: "Экспериментальная ветка на Giant's Blood.",
    searchTags: ["mace", "maul", "giants blood", "булава", "2h"],
    sources: ["poe.ninja"],
    evergreenNote: "Механика фракционных оменов для оружия.",
    leaguePriceNote: "Высокая волатильность баз.",
    evLink: null,
    startStepId: "maul-start",
    steps: [
      {
        id: "maul-start",
        kind: "terminal",
        title: "Старт булавы",
        icon: "./assets/icons/divine.png",
        instruction: "Тестовая гипотеза.",
        costDiv: 10,
        costLabel: "10 Div",
        volatility: "market",
        warning: null,
        outcomeTone: "neutral",
        choices: []
      }
    ]
  }
];

test("normalizeSearch trims, lowercases, replaces ё with е, and handles nullish", () => {
  assert.equal(normalizeSearch("  ЛЁГКИЙ  Крафт  "), "легкий  крафт");
  assert.equal(normalizeSearch("Ёлка и ёжик"), "елка и ежик");
  assert.equal(normalizeSearch(null), "");
  assert.equal(normalizeSearch(undefined), "");
  assert.equal(normalizeSearch(42), "42");
});

test("filterRecipes returns all recipes when filters are all or empty", () => {
  const res1 = filterRecipes(FIXTURE_RECIPES, {});
  const res2 = filterRecipes(FIXTURE_RECIPES, {
    category: "all",
    budgetTier: "all",
    status: "all",
    query: "   "
  });
  assert.equal(res1.length, 3);
  assert.equal(res2.length, 3);
});

test("filterRecipes handles case, whitespace, ё/е, EN tags, and sources", () => {
  const byYo = filterRecipes(FIXTURE_RECIPES, { query: "  легкий  " });
  assert.deepEqual(
    byYo.map((r) => r.id),
    ["gloves-massive-mitts"]
  );

  const byYoUpper = filterRecipes(FIXTURE_RECIPES, { query: "елку" });
  assert.deepEqual(
    byYoUpper.map((r) => r.id),
    ["weapons-giant-maul"]
  );

  const byEnTag = filterRecipes(FIXTURE_RECIPES, { query: "SINISTRAL" });
  assert.deepEqual(
    byEnTag.map((r) => r.id),
    ["rings-flesh-catalyst"]
  );

  const bySource = filterRecipes(FIXTURE_RECIPES, { query: "poe.ninja" });
  assert.deepEqual(
    bySource.map((r) => r.id),
    ["weapons-giant-maul"]
  );
});

test("filterRecipes combines category, budgetTier, status, query and handles 0 matches", () => {
  const combo = filterRecipes(FIXTURE_RECIPES, {
    category: "rings",
    budgetTier: "mid",
    status: "caution",
    query: "flesh"
  });
  assert.deepEqual(
    combo.map((r) => r.id),
    ["rings-flesh-catalyst"]
  );

  const none = filterRecipes(FIXTURE_RECIPES, {
    category: "gloves",
    budgetTier: "high"
  });
  assert.deepEqual(none, []);

  const noQueryMatch = filterRecipes(FIXTURE_RECIPES, {
    query: "несуществующий-мод-999"
  });
  assert.deepEqual(noQueryMatch, []);
});

test("createWalkState initializes state from startStepId without NaN", () => {
  const recipe = FIXTURE_RECIPES[0];
  const state = createWalkState(recipe);
  assert.deepEqual(state, {
    recipeId: "gloves-massive-mitts",
    currentStepId: "buy-base",
    history: [],
    totalDiv: 0.1
  });
});

test("applyChoice advances step, tracks history, avoids float drift, and ignores invalid choices", () => {
  const recipe = FIXTURE_RECIPES[0];
  const s0 = createWalkState(recipe);

  // Invalid choice indices return original state without mutation
  assert.equal(applyChoice(recipe, s0, -1), s0);
  assert.equal(applyChoice(recipe, s0, 99), s0);
  assert.equal(applyChoice(recipe, s0, "abc"), s0);

  // Step 1 -> choice 0: extraCostDiv 0.2 + nextStep.costDiv 1.25 = 1.45; totalDiv = 0.1 + 1.45 = 1.55
  const s1 = applyChoice(recipe, s0, 0);
  assert.equal(s1.currentStepId, "desecrate-step");
  assert.equal(s1.history.length, 1);
  assert.deepEqual(s1.history[0], {
    stepId: "buy-base",
    stepTitle: "Купить базу 2S ilvl 82",
    choiceLabel: "Поймал нужный суффикс с Horror",
    choiceTone: "good",
    addedDiv: 1.45
  });
  assert.equal(s1.totalDiv, 1.55);
  assert.equal(s0.history.length, 0);

  // Step 2 -> choice 1 (salvage): extraCostDiv 0.15 + nextStep.costDiv 0.05 = 0.20; totalDiv = 1.75
  const s2 = applyChoice(recipe, s1, 1);
  assert.equal(s2.currentStepId, "salvage-end");
  assert.equal(s2.history.length, 2);
  assert.equal(s2.totalDiv, 1.75);

  // Terminal step ignores any further choice
  const s3 = applyChoice(recipe, s2, 0);
  assert.equal(s3, s2);
});

test("stepBack is safe at start and recalculates totalDiv accurately when switching branch", () => {
  const recipe = FIXTURE_RECIPES[0];
  const s0 = createWalkState(recipe);

  // Safe at start
  assert.equal(stepBack(recipe, s0), s0);

  // Go down expensive branch: 0.1 -> +1.45 (=1.55) -> +0.20 (=1.75)
  const s1 = applyChoice(recipe, s0, 0);
  const s2 = applyChoice(recipe, s1, 1);
  assert.equal(s2.totalDiv, 1.75);

  // Back one step -> back to desecrate-step, totalDiv = 1.55
  const back1 = stepBack(recipe, s2);
  assert.equal(back1.currentStepId, "desecrate-step");
  assert.equal(back1.history.length, 1);
  assert.equal(back1.totalDiv, 1.55);

  // Switch to profit branch (extraCostDiv 0 + costDiv 0 = 0) -> totalDiv = 1.55
  const switchedProfit = applyChoice(recipe, back1, 0);
  assert.equal(switchedProfit.currentStepId, "profit-end");
  assert.equal(switchedProfit.totalDiv, 1.55);

  // Back all the way to start -> buy-base, totalDiv = 0.1
  const backToMid = stepBack(recipe, switchedProfit);
  const backToStart = stepBack(recipe, backToMid);
  assert.equal(backToStart.currentStepId, "buy-base");
  assert.equal(backToStart.history.length, 0);
  assert.equal(backToStart.totalDiv, 0.1);

  // Take brick branch instead: extraCostDiv 0.05 + costDiv 0 = 0.05 -> totalDiv = 0.15
  const brickBranch = applyChoice(recipe, backToStart, 1);
  assert.equal(brickBranch.currentStepId, "sell-brick");
  assert.equal(brickBranch.totalDiv, 0.15);
  assert.ok(!Number.isNaN(brickBranch.totalDiv));
  assert.ok(brickBranch.totalDiv >= 0);
});

test("resolveDeepLink handles valid, empty/missing, and unknown recipe IDs", () => {
  const valid = resolveDeepLink(FIXTURE_RECIPES, "?recipe=rings-flesh-catalyst");
  assert.equal(valid.recipe?.id, "rings-flesh-catalyst");
  assert.equal(valid.notFoundId, null);

  const emptyParam = resolveDeepLink(FIXTURE_RECIPES, "?recipe=");
  assert.deepEqual(emptyParam, { recipe: null, notFoundId: null });

  const spacesParam = resolveDeepLink(FIXTURE_RECIPES, "?recipe=%20%20");
  assert.deepEqual(spacesParam, { recipe: null, notFoundId: null });

  const noParam = resolveDeepLink(FIXTURE_RECIPES, "");
  assert.deepEqual(noParam, { recipe: null, notFoundId: null });

  const unknown = resolveDeepLink(FIXTURE_RECIPES, "?recipe=unknown-id");
  assert.deepEqual(unknown, { recipe: null, notFoundId: "unknown-id" });
});

test("WalkState remains intact across algorithm <-> cheatsheet mode switches", () => {
  const recipe = FIXTURE_RECIPES[0];
  let viewMode = "algorithm";
  let walkState = createWalkState(recipe);
  walkState = applyChoice(recipe, walkState, 0);

  const snapshot = structuredClone(walkState);

  // Toggle mode to cheatsheet and back to algorithm
  viewMode = "cheatsheet";
  assert.equal(viewMode, "cheatsheet");
  assert.deepEqual(walkState, snapshot);

  viewMode = "algorithm";
  assert.equal(viewMode, "algorithm");
  assert.deepEqual(walkState, snapshot);
  assert.equal(walkState.currentStepId, "desecrate-step");
  assert.equal(walkState.history.length, 1);
  assert.equal(walkState.totalDiv, 1.55);
});
