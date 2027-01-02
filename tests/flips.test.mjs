import test from "node:test";
import assert from "node:assert/strict";

import {
  filterFlips,
  sortFlips,
  filterLiquidPairs,
  calculateTradePlan,
  formatRelativeAge,
  safeIconUrl,
  MAX_SLOTS,
  DEFAULT_GOLD_COSTS,
  narrowUnitsPerHour,
  formatRateInput,
  bumpBuyPrice,
  computeBreakeven,
  computeWholeOrderPairs,
  computeMarketShare,
  getRoiTrafficLight,
  estimateRoundGoldCost,
  computeBankSummary,
  consolidateBankToCurrency,
  computeCurrencyPrep,
  buildBankStrategy,
  pluralizeDeals,
  addOrderToState,
  reopenOrderInState,
  closeOrderInState,
  clearClosedOrders,
  computeWallPlacement,
  calculateAltTradePlan,
  compareWallStrategies,
  computeActualProfitFromRevenue,
  normalizePersistedBank,
  computeTurnoverPerMinute,
  estimateOrderFillWindow,
  formatUtcHour,
  resolveGameRatioFormat,
  formatGameAltMirror,
  detectInvertedRatioHint,
  getRuSubtitle,
  humanizeItemName,
  computeLegTurnovers
} from "../assets/js/flips-engine.js";

const RATES = {
  exPerDiv: 331.2,
  chaosPerDiv: 18.35,
  exPerChaos: 18.83
};

const FIXTURE_FLIPS = [
  {
    id: "ex-to-div:gemcutters-prism",
    route: "ex-to-div",
    baseItemTypeId: "gemcutters-prism",
    name: "Gemcutter's Prism",
    category: "currency",
    categoryLabel: "Валюта",
    iconUrl: "https://web.poecdn.com/gen/image/gemcutter.png",
    buyCurrency: "Ex",
    sellCurrency: "Div",
    buyVwap: 3.0781,
    sellVwap: 0.01431,
    unitsPerDiv: 69.9,
    goldIntensity: "high",
    spreadPct: 53.94,
    conservativeSpreadPct: 24.3,
    buyVolPerHour: 59007,
    sellVolPerHour: 278,
    minLegDivEquiv: 178.2,
    liquidityTier: "high",
    score: 280.1
  },
  {
    id: "ex-to-div:omen-of-homogenising",
    route: "ex-to-div",
    baseItemTypeId: "omen-of-homogenising",
    name: "Omen of Homogenising Coronation",
    category: "omens",
    categoryLabel: "Омены",
    iconUrl: "https://web.poecdn.com/gen/image/omen.png",
    buyCurrency: "Ex",
    sellCurrency: "Div",
    buyVwap: 18.0,
    sellVwap: 0.072,
    unitsPerDiv: 13.9,
    goldIntensity: "medium",
    spreadPct: 32.48,
    conservativeSpreadPct: 16.5,
    buyVolPerHour: 12000,
    sellVolPerHour: 45,
    minLegDivEquiv: 36.2,
    liquidityTier: "medium",
    score: 140.5
  },
  {
    id: "chaos-to-div:essence-of-horror",
    route: "chaos-to-div",
    baseItemTypeId: "essence-of-horror",
    name: "Essence of Horror",
    category: "essences",
    categoryLabel: "Эссенции",
    iconUrl: "https://cdn.poe2scout.com/essences/horror.png",
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    buyVwap: 20.0,
    sellVwap: 1.24,
    unitsPerDiv: 0.81,
    goldIntensity: "low",
    spreadPct: 13.77,
    conservativeSpreadPct: 9.2,
    buyVolPerHour: 8500,
    sellVolPerHour: 410,
    minLegDivEquiv: 410.0,
    liquidityTier: "high",
    score: 195.0
  },
  {
    id: "div-to-ex:exalted-shard-box",
    route: "div-to-ex",
    baseItemTypeId: "breach-catalyst",
    name: "Flesh Catalyst",
    category: "catalysts",
    categoryLabel: "Катализаторы",
    iconUrl: "./assets/icons/divine.png",
    buyCurrency: "Div",
    sellCurrency: "Ex",
    buyVwap: 0.025,
    sellVwap: 9.5,
    unitsPerDiv: 40.0,
    goldIntensity: "high",
    spreadPct: 14.73,
    conservativeSpreadPct: 11.4,
    buyVolPerHour: 95,
    sellVolPerHour: 42000,
    minLegDivEquiv: 95.0,
    liquidityTier: "high",
    score: 210.0
  }
];

const FIXTURE_LIQUID_PAIRS = [
  {
    baseItemTypeId: "gemcutters-prism",
    name: "Gemcutter's Prism",
    category: "currency",
    categoryLabel: "Валюта",
    iconUrl: "https://web.poecdn.com/gen/image/gemcutter.png",
    exVwap: 3.0781,
    divVwap: 0.01431,
    unitsPerDiv: 69.9,
    exVolPerHour: 59007,
    divVolPerHour: 278,
    goldIntensity: "high",
    liquidityTier: "high",
    exToDivSpreadPct: 53.94
  },
  {
    baseItemTypeId: "omen-of-light",
    name: "Omen of Light",
    category: "omens",
    categoryLabel: "Омены",
    iconUrl: "https://web.poecdn.com/gen/image/omen-light.png",
    exVwap: 18.0,
    divVwap: 0.06,
    unitsPerDiv: 16.7,
    exVolPerHour: 15000,
    divVolPerHour: 35,
    goldIntensity: "medium",
    liquidityTier: "medium",
    exToDivSpreadPct: 10.4
  }
];

test("filterFlips filters by route, category, liquidity, goldOnly, and search", () => {
  assert.equal(filterFlips(FIXTURE_FLIPS, { route: "ex-to-div" }).length, 2);
  assert.equal(filterFlips(FIXTURE_FLIPS, { route: "ex-to-div", goldOnly: true }).length, 1);
  assert.equal(filterFlips(FIXTURE_FLIPS, { route: "ex-to-div", liquidity: "high" }).length, 1);
  assert.equal(filterFlips(FIXTURE_FLIPS, { category: "omens" }).length, 1);
  assert.equal(filterFlips(FIXTURE_FLIPS, { search: "horror" })[0].baseItemTypeId, "essence-of-horror");
  assert.equal(filterFlips(FIXTURE_FLIPS, { search: "катализ" })[0].baseItemTypeId, "breach-catalyst");
  assert.deepEqual(filterFlips(null, { route: "ex-to-div" }), []);
});

test("sortFlips sorts by score, spread, liquidity, and gold without mutating input", () => {
  const originalIds = FIXTURE_FLIPS.map((x) => x.id);

  const byScore = sortFlips(FIXTURE_FLIPS, "score").map((x) => x.baseItemTypeId);
  assert.deepEqual(byScore, [
    "gemcutters-prism",
    "breach-catalyst",
    "essence-of-horror",
    "omen-of-homogenising"
  ]);

  const bySpread = sortFlips(FIXTURE_FLIPS, "spread").map((x) => x.baseItemTypeId);
  assert.deepEqual(bySpread, [
    "gemcutters-prism",
    "omen-of-homogenising",
    "breach-catalyst",
    "essence-of-horror"
  ]);

  const byLiquidity = sortFlips(FIXTURE_FLIPS, "liquidity").map((x) => x.baseItemTypeId);
  assert.deepEqual(byLiquidity, [
    "essence-of-horror",
    "gemcutters-prism",
    "breach-catalyst",
    "omen-of-homogenising"
  ]);

  const byGold = sortFlips(FIXTURE_FLIPS, "gold").map((x) => x.baseItemTypeId);
  assert.deepEqual(byGold, [
    "gemcutters-prism",
    "breach-catalyst",
    "omen-of-homogenising",
    "essence-of-horror"
  ]);

  assert.deepEqual(FIXTURE_FLIPS.map((x) => x.id), originalIds);
});

test("filterLiquidPairs filters by category, goldOnly, liquidity, and search", () => {
  assert.equal(filterLiquidPairs(FIXTURE_LIQUID_PAIRS, {}).length, 2);
  assert.equal(filterLiquidPairs(FIXTURE_LIQUID_PAIRS, { category: "omens" }).length, 1);
  assert.equal(filterLiquidPairs(FIXTURE_LIQUID_PAIRS, { goldOnly: true }).length, 1);
  assert.equal(filterLiquidPairs(FIXTURE_LIQUID_PAIRS, { liquidity: "high" }).length, 1);
  assert.equal(filterLiquidPairs(FIXTURE_LIQUID_PAIRS, { search: "light" })[0].baseItemTypeId, "omen-of-light");
  assert.deepEqual(filterLiquidPairs(undefined, {}), []);
});

test("calculateTradePlan computes Ex -> Div cross-currency flip accurately", () => {
  const plan = calculateTradePlan({
    budgetAmount: 300,
    buyCurrency: "Ex",
    sellCurrency: "Div",
    buyPrice: 3.0,
    sellPrice: 0.014,
    rates: RATES
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.units, 100);
  assert.equal(plan.spendAmount, 300);
  assert.ok(Math.abs(plan.revenueAmount - 1.4) < 1e-6);
  // 1.4 Div = 463.68 Ex; profit = 163.68 Ex
  assert.ok(Math.abs(plan.profitInBuyCurrency - 163.68) < 1e-4);
  assert.ok(Math.abs(plan.profitInDiv - (163.68 / 331.2)) < 1e-4);
  assert.ok(Math.abs(plan.roiPct - (163.68 / 300) * 100) < 1e-3);
});

test("calculateTradePlan computes Chaos -> Div and Div -> Ex and Div -> Chaos", () => {
  const chaosToDiv = calculateTradePlan({
    budgetAmount: 100,
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    buyPrice: 20,
    sellPrice: 1.25,
    rates: RATES
  });
  assert.equal(chaosToDiv.valid, true);
  assert.equal(chaosToDiv.units, 5);
  assert.equal(chaosToDiv.spendAmount, 100);
  assert.equal(chaosToDiv.revenueAmount, 6.25);
  // 6.25 Div * 18.35 = 114.6875 Chaos -> profit = 14.6875 Chaos
  assert.ok(Math.abs(chaosToDiv.profitInBuyCurrency - 14.6875) < 1e-4);
  assert.ok(Math.abs(chaosToDiv.roiPct - 14.6875) < 1e-3);

  const divToEx = calculateTradePlan({
    budgetAmount: 2,
    buyCurrency: "Div",
    sellCurrency: "Ex",
    buyPrice: 0.025,
    sellPrice: 9.5,
    rates: RATES
  });
  assert.equal(divToEx.valid, true);
  assert.equal(divToEx.units, 80);
  assert.equal(divToEx.spendAmount, 2);
  assert.equal(divToEx.revenueAmount, 760);
  // 760 / 331.2 = 2.294686 Div -> profit = 0.294686 Div
  assert.ok(Math.abs(divToEx.profitInBuyCurrency - (760 / 331.2 - 2)) < 1e-4);
  assert.ok(Math.abs(divToEx.profitInDiv - divToEx.profitInBuyCurrency) < 1e-6);

  const divToChaos = calculateTradePlan({
    budgetAmount: 1,
    buyCurrency: "Div",
    sellCurrency: "Chaos",
    buyPrice: 0.1,
    sellPrice: 2.2,
    rates: RATES
  });
  assert.equal(divToChaos.valid, true);
  assert.equal(divToChaos.units, 10);
  assert.equal(divToChaos.revenueAmount, 22);
  assert.ok(Math.abs(divToChaos.profitInDiv - (22 / 18.35 - 1)) < 1e-4);
});

test("calculateTradePlan supports in-pair Ex -> Ex flip (buy 18 Ex, sell 21.8 Ex)", () => {
  const plan = calculateTradePlan({
    budgetAmount: 180,
    buyCurrency: "Ex",
    sellCurrency: "Ex",
    buyPrice: 18,
    sellPrice: 21.8,
    rates: RATES
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.units, 10);
  assert.equal(plan.spendAmount, 180);
  assert.ok(Math.abs(plan.revenueAmount - 218) < 1e-6);
  assert.ok(Math.abs(plan.profitInBuyCurrency - 38) < 1e-6);
  assert.ok(Math.abs(plan.profitInDiv - (38 / 331.2)) < 1e-5);
  assert.ok(Math.abs(plan.roiPct - (38 / 180) * 100) < 1e-3);
});

test("calculateTradePlan returns valid:false on invalid or insufficient inputs", () => {
  assert.equal(
    calculateTradePlan({
      budgetAmount: 0,
      buyCurrency: "Ex",
      sellCurrency: "Div",
      buyPrice: 3,
      sellPrice: 0.014,
      rates: RATES
    }).valid,
    false
  );

  assert.equal(
    calculateTradePlan({
      budgetAmount: 2,
      buyCurrency: "Ex",
      sellCurrency: "Div",
      buyPrice: 5,
      sellPrice: 0.02,
      rates: RATES
    }).valid,
    false
  );

  assert.equal(
    calculateTradePlan({
      budgetAmount: 100,
      buyCurrency: "Ex",
      sellCurrency: "Div",
      buyPrice: -1,
      sellPrice: 0.02,
      rates: RATES
    }).valid,
    false
  );
});

test("formatRelativeAge formats human-readable snapshot freshness", () => {
  const base = Date.parse("2027-01-01T10:00:00Z");
  assert.equal(formatRelativeAge("2027-01-01T09:58:00Z", base), "только что");
  assert.equal(formatRelativeAge("2027-01-01T09:30:00Z", base), "~30 мин назад");
  assert.equal(formatRelativeAge("2027-01-01T09:00:00Z", base), "~1 ч назад");
  assert.equal(formatRelativeAge("2027-01-01T07:50:00Z", base), "2 ч назад");
  assert.equal(formatRelativeAge("2026-12-30T10:00:00Z", base), "2 дн назад");
  assert.equal(formatRelativeAge("not-a-date", base), "время неизвестно");
});

test("safeIconUrl allows only trusted local icons and GGG/poe2scout HTTPS CDNs", () => {
  assert.equal(
    safeIconUrl("https://web.poecdn.com/gen/image/test.png"),
    "https://web.poecdn.com/gen/image/test.png"
  );
  assert.equal(
    safeIconUrl("https://cdn.poe2scout.com/currency/divine.png"),
    "https://cdn.poe2scout.com/currency/divine.png"
  );
  assert.equal(
    safeIconUrl("./assets/icons/chaos.png"),
    "./assets/icons/chaos.png"
  );

  // Blocked inputs -> fallback
  const fallback = "./assets/icons/divine.png";
  assert.equal(safeIconUrl("./assets/icons/../art/secret.png"), fallback);
  assert.equal(safeIconUrl("javascript:alert(1)"), fallback);
  assert.equal(safeIconUrl("http://web.poecdn.com/gen/image/test.png"), fallback);
  assert.equal(safeIconUrl("https://evil.example.com/icon.png"), fallback);
  assert.equal(safeIconUrl("data:image/svg+xml,<svg/>"), fallback);
  assert.equal(safeIconUrl(""), fallback);
  assert.equal(safeIconUrl(null), fallback);
});

// =========================================================================
// TDD: Hideout Trader HQ (narrowUnitsPerHour, formatRateInput, bumpBuyPrice,
// whole pairs, breakeven, gold & bank strategy, Chaos vs Ex, orders limit)
// =========================================================================

test("narrowUnitsPerHour computes min leg in units/h and guards against zero/invalid", () => {
  // Gemcutter: buy 59007 / 3.0781 = 19169.94, sell 278 / 0.01431 = 19426.97 -> min ~19169.94
  const gem = narrowUnitsPerHour(FIXTURE_FLIPS[0]);
  assert.ok(Math.abs(gem - 59007 / 3.0781) < 1e-2);

  // Essence of Horror: buy 8500 / 20 = 425, sell 410 / 1.24 = 330.645 -> min ~330.645
  const horror = narrowUnitsPerHour(FIXTURE_FLIPS[2]);
  assert.ok(Math.abs(horror - 410 / 1.24) < 1e-2);

  // In-pair item
  const inPair = narrowUnitsPerHour(FIXTURE_LIQUID_PAIRS[0]);
  assert.ok(Math.abs(inPair - 59007 / 3.0781) < 1e-2);

  // Guard against division by zero / missing fields
  assert.equal(narrowUnitsPerHour({ buyVolPerHour: 100, buyVwap: 0, sellVolPerHour: 10, sellVwap: 1 }), 0);
  assert.equal(narrowUnitsPerHour({ buyVolPerHour: 100, buyVwap: 2, sellVolPerHour: 0, sellVwap: 0 }), 0);
  assert.equal(narrowUnitsPerHour(null), 0);
});

test("formatRateInput preserves precision for <1 without rounding to 0.00 and trims >=1 to 2 decimals", () => {
  assert.equal(formatRateInput(0.01589), "0.0159");
  assert.equal(formatRateInput(0.0042), "0.0042");
  assert.equal(formatRateInput(0.625), "0.625");
  assert.equal(formatRateInput(1.6), "1.6");
  assert.equal(formatRateInput(3.0781), "3.08");
  assert.equal(formatRateInput(18.80), "18.8");
  assert.equal(formatRateInput(0), "");
  assert.equal(formatRateInput(-5), "");
  assert.equal(formatRateInput(NaN), "");
});

test("bumpBuyPrice shifts buy price +1% ahead of wall in both Alt formats", () => {
  // 1 шт : X вал -> paying 1% MORE currency per item
  const up = bumpBuyPrice(20, "item-per-cur", 1);
  assert.ok(Math.abs(up - 20.2) < 1e-6);

  // 1 вал : X шт -> asking 1% FEWER items per 1 currency
  const down = bumpBuyPrice(10, "cur-per-item", 1);
  assert.ok(Math.abs(down - 10 / 1.01) < 1e-6);

  // Small rate < 1 stays precise when formatted
  const smallUp = bumpBuyPrice(0.015, "item-per-cur", 1);
  assert.equal(formatRateInput(smallUp), "0.0152");
});

test("computeBreakeven returns exact zero-profit price in sell currency and units-per-sell format", () => {
  // Bought 20 units for 235 Chaos; chaosPerDiv = 18.8 -> costInDiv = 12.5 Div
  // Breakeven sell = 12.5 / 20 = 0.625 Div/unit -> 1 Div : 1.60 units
  const be = computeBreakeven({
    units: 20,
    spendAmount: 235,
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    rates: { exPerDiv: 335, chaosPerDiv: 18.8, exPerChaos: 18.4 }
  });
  assert.equal(be.valid, true);
  assert.ok(Math.abs(be.costInDiv - 12.5) < 1e-6);
  assert.ok(Math.abs(be.pricePerUnitInSell - 0.625) < 1e-6);
  assert.ok(Math.abs(be.unitsPerSellUnit - 1.6) < 1e-6);

  assert.equal(computeBreakeven({ units: 0, spendAmount: 100, buyCurrency: "Chaos", sellCurrency: "Div", rates: RATES }).valid, false);
});

test("computeWholeOrderPairs generates exact integer I WANT / I HAVE and 2 distinct alternatives", () => {
  // Buy side: 10 units at 12.4 Chaos/unit -> I WANT 10 items, I HAVE 124 Chaos
  const buyPairs = computeWholeOrderPairs({
    side: "buy",
    units: 10,
    pricePerUnit: 12.4
  });
  assert.equal(buyPairs.valid, true);
  assert.equal(buyPairs.exact.want, 10);
  assert.equal(buyPairs.exact.have, 124);

  // Sell side: 20 units at 0.75 Div/unit -> I WANT 15 Div, I HAVE 20 items
  const sellPairs = computeWholeOrderPairs({
    side: "sell",
    units: 20,
    pricePerUnit: 0.75
  });
  assert.equal(sellPairs.valid, true);
  assert.equal(sellPairs.exact.want, 15);
  assert.equal(sellPairs.exact.have, 20);
  assert.equal(sellPairs.alternatives.length, 2);
  // Alternatives must be distinct integers and differ from exact
  const keys = new Set([
    `${sellPairs.exact.want}:${sellPairs.exact.have}`,
    ...sellPairs.alternatives.map((a) => `${a.want}:${a.have}`)
  ]);
  assert.equal(keys.size, 3);
  for (const alt of sellPairs.alternatives) {
    assert.ok(Number.isInteger(alt.want) && alt.want >= 1);
    assert.ok(Number.isInteger(alt.have) && alt.have >= 1);
    assert.ok(alt.pricePerUnit > 0);
  }
});

test("computeMarketShare and getRoiTrafficLight classify thresholds accurately", () => {
  assert.equal(computeMarketShare(10, 200).tier, "fast");     // 5% <= 10%
  assert.equal(computeMarketShare(30, 200).tier, "medium");   // 15% in (10, 20]
  assert.equal(computeMarketShare(50, 200).tier, "slow");     // 25% > 20%
  assert.equal(computeMarketShare(10, 0).tier, "unknown");

  assert.equal(getRoiTrafficLight(12.5).level, "green");
  assert.equal(getRoiTrafficLight(10).level, "green");
  assert.equal(getRoiTrafficLight(6.5).level, "yellow");
  assert.equal(getRoiTrafficLight(2.0).level, "orange");
  assert.equal(getRoiTrafficLight(-0.1).level, "red");
});

test("estimateRoundGoldCost reacts to configurable Ex gold rate", () => {
  const highEx = estimateRoundGoldCost({
    units: 100,
    spendAmount: 3000,
    buyCurrency: "Ex",
    revenueAmount: 10,
    sellCurrency: "Div",
    goldCosts: { ...DEFAULT_GOLD_COSTS, Ex: 120 }
  });
  const lowEx = estimateRoundGoldCost({
    units: 100,
    spendAmount: 3000,
    buyCurrency: "Ex",
    revenueAmount: 10,
    sellCurrency: "Div",
    goldCosts: { ...DEFAULT_GOLD_COSTS, Ex: 40 }
  });
  assert.ok(highEx.totalGold > lowEx.totalGold);
  assert.equal(highEx.totalGold - lowEx.totalGold, 3000 * (120 - 40));
});

test("computeBankSummary sums bank currencies + todayEarnedDiv and calculates progress", () => {
  const summary = computeBankSummary(
    { chaos: 1880, div: 70, ex: 335, goldMln: 6.5, targetDiv: 288 },
    { exPerDiv: 335, chaosPerDiv: 18.8, exPerChaos: 18.4 },
    12
  );
  // 70 + 100 + 1 = 171 base + 12 today = 183 Div
  assert.ok(Math.abs(summary.baseDiv - 171) < 1e-6);
  assert.ok(Math.abs(summary.totalDiv - 183) < 1e-6);
  assert.ok(Math.abs(summary.remainingDiv - 105) < 1e-6);
  assert.ok(summary.progressPct > 63 && summary.progressPct < 64);
  assert.ok(Math.abs(summary.goldLimitPerDiv - (6_500_000 / 105)) < 1);
});

test("buildBankStrategy builds 5-7 slots, respects save-gold profile, and flips Chaos vs Ex verdict with Ex gold cost", () => {
  const richFlips = [
    ...FIXTURE_FLIPS,
    {
      id: "chaos-to-div:omen-of-light",
      route: "chaos-to-div",
      baseItemTypeId: "omen-of-light",
      name: "Omen of Light",
      category: "ritual",
      categoryLabel: "Омены",
      iconUrl: "https://web.poecdn.com/gen/image/omen-light.png",
      buyCurrency: "Chaos",
      sellCurrency: "Div",
      buyVwap: 15.0,
      sellVwap: 0.92,
      unitsPerDiv: 1.08,
      goldIntensity: "low",
      spreadPct: 12.5,
      conservativeSpreadPct: 9.0,
      buyVolPerHour: 6000,
      sellVolPerHour: 350,
      minLegDivEquiv: 320,
      liquidityTier: "high",
      score: 185
    },
    {
      id: "chaos-to-div:liquid-fear",
      route: "chaos-to-div",
      baseItemTypeId: "liquid-fear",
      name: "Liquid Fear",
      category: "delirium",
      categoryLabel: "Эмоции",
      iconUrl: "https://web.poecdn.com/gen/image/liquid-fear.png",
      buyCurrency: "Chaos",
      sellCurrency: "Div",
      buyVwap: 12.0,
      sellVwap: 0.72,
      unitsPerDiv: 1.39,
      goldIntensity: "low",
      spreadPct: 11.0,
      conservativeSpreadPct: 8.2,
      buyVolPerHour: 4800,
      sellVolPerHour: 260,
      minLegDivEquiv: 260,
      liquidityTier: "high",
      score: 170
    },
    {
      id: "div-to-chaos:audience-with-the-king",
      route: "div-to-chaos",
      baseItemTypeId: "audience-with-the-king",
      name: "An Audience with the King",
      category: "fragments",
      categoryLabel: "Фрагменты",
      iconUrl: "https://web.poecdn.com/gen/image/audience.png",
      buyCurrency: "Div",
      sellCurrency: "Chaos",
      buyVwap: 1.0,
      sellVwap: 20.5,
      unitsPerDiv: 1.0,
      goldIntensity: "low",
      spreadPct: 11.7,
      conservativeSpreadPct: 8.5,
      buyVolPerHour: 210,
      sellVolPerHour: 4200,
      minLegDivEquiv: 210,
      liquidityTier: "high",
      score: 190
    }
  ];

  const bank = { chaos: 1500, div: 70, ex: 0, goldMln: 6.5, targetDiv: 288 };

  const balanced = buildBankStrategy({
    flips: richFlips,
    rates: RATES,
    bank,
    goldCosts: { ...DEFAULT_GOLD_COSTS, Ex: 120 },
    strategy: "balance"
  });
  assert.ok(balanced.slots.length >= 5 && balanced.slots.length <= 7);
  assert.ok(balanced.slots.some((s) => s.item.route === "div-to-chaos" && s.item.name === "An Audience with the King"));
  assert.ok(balanced.slots.some((s) => s.item.route === "ex-to-div"));
  for (const slot of balanced.slots) {
    assert.ok(Number.isInteger(slot.recommendedQty) && slot.recommendedQty >= 1);
    assert.ok(slot.narrowUnitsPerHour > 0);
  }
  // At 120 gold/Ex, Ex contour is gold-heavy vs Chaos
  assert.ok(balanced.comparison.exContour.avgGoldPerDiv > balanced.comparison.chaosContour.avgGoldPerDiv);

  const saveGold = buildBankStrategy({
    flips: richFlips,
    rates: RATES,
    bank,
    goldCosts: { ...DEFAULT_GOLD_COSTS, Ex: 120 },
    strategy: "save-gold"
  });
  assert.equal(saveGold.slots.some((s) => s.item.route === "ex-to-div" || s.item.route === "div-to-ex"), false);

  const cheapEx = buildBankStrategy({
    flips: richFlips,
    rates: RATES,
    bank: { ...bank, goldMln: 20 },
    goldCosts: { ...DEFAULT_GOLD_COSTS, Ex: 20 },
    strategy: "max-div"
  });
  assert.equal(cheapEx.comparison.verdict.winner, "ex");
});

test("pluralizeDeals uses proper Russian declension", () => {
  assert.equal(pluralizeDeals(0), "0 сделок");
  assert.equal(pluralizeDeals(1), "1 сделка");
  assert.equal(pluralizeDeals(2), "2 сделки");
  assert.equal(pluralizeDeals(4), "4 сделки");
  assert.equal(pluralizeDeals(5), "5 сделок");
  assert.equal(pluralizeDeals(11), "11 сделок");
  assert.equal(pluralizeDeals(14), "14 сделок");
  assert.equal(pluralizeDeals(21), "21 сделка");
  assert.equal(pluralizeDeals(22), "22 сделки");
  assert.equal(pluralizeDeals(25), "25 сделок");
});

test("order tracker enforces hard MAX_SLOTS=10 limit on add and reopen, and preserves daily earnings on clearClosed", () => {
  assert.equal(MAX_SLOTS, 10);

  let orders = [];
  for (let i = 1; i <= 10; i++) {
    const res = addOrderToState(orders, { id: `o-${i}`, name: `Item ${i}`, status: "buying" });
    assert.equal(res.ok, true);
    orders = res.orders;
  }

  // 11th active order must be rejected
  const overflow = addOrderToState(orders, { id: "o-11", name: "Item 11", status: "buying" });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.orders.length, 10);

  // Close order #1 -> daily log gets +2.5 Div, now 9 active slots
  const closed1 = closeOrderInState(orders, {}, "o-1", 2.5, "2027-01-01");
  assert.equal(closed1.dailyLog["2027-01-01"].profitDiv, 2.5);
  assert.equal(closed1.dailyLog["2027-01-01"].count, 1);

  // Add 10th active order -> succeeds
  const added10 = addOrderToState(closed1.orders, { id: "o-11", name: "Item 11", status: "buying" });
  assert.equal(added10.ok, true);

  // Try to reopen closed o-1 while 10 active exist -> MUST be rejected
  const reopenBlocked = reopenOrderInState(added10.orders, "o-1");
  assert.equal(reopenBlocked.ok, false);

  // Clear closed removes o-1 from list, but dailyLog stays intact
  const cleaned = clearClosedOrders(added10.orders);
  assert.equal(cleaned.length, 10);
  assert.equal(cleaned.some((o) => o.id === "o-1"), false);
  assert.equal(closed1.dailyLog["2027-01-01"].profitDiv, 2.5);
});

// =========================================================================
// Regression tests for review #26
// =========================================================================

test("formatRateInput preserves significant digits for <0.01 without scientific notation so +1% always moves", () => {
  assert.equal(formatRateInput(bumpBuyPrice(0.004, "item-per-cur", 1)), "0.00404");
  const tinyBumped = formatRateInput(bumpBuyPrice(0.00042, "item-per-cur", 1));
  assert.equal(tinyBumped, "0.0004242");
  assert.equal(tinyBumped.includes("e"), false);
  assert.equal(formatRateInput(0.0063), "0.0063");
  assert.equal(formatRateInput(0.0792), "0.0792");
});

test("buildBankStrategy deduplicates by baseItemTypeId and strictly respects small bankroll budget", () => {
  const dupFlips = [
    ...FIXTURE_FLIPS,
    {
      id: "chaos-to-div:omen-of-homogenising",
      route: "chaos-to-div",
      baseItemTypeId: "omen-of-homogenising",
      name: "Omen of Homogenising Coronation",
      category: "omens",
      categoryLabel: "Омены",
      iconUrl: "https://web.poecdn.com/gen/image/omen.png",
      buyCurrency: "Chaos",
      sellCurrency: "Div",
      buyVwap: 20.0,
      sellVwap: 1.25,
      unitsPerDiv: 0.8,
      goldIntensity: "low",
      spreadPct: 14.5,
      conservativeSpreadPct: 10.2,
      buyVolPerHour: 4000,
      sellVolPerHour: 200,
      minLegDivEquiv: 200,
      liquidityTier: "high",
      score: 230
    },
    {
      id: "chaos-to-div:expensive-item",
      route: "chaos-to-div",
      baseItemTypeId: "expensive-item",
      name: "Mirror Shard",
      category: "currency",
      categoryLabel: "Валюта",
      iconUrl: "https://web.poecdn.com/gen/image/mirror.png",
      buyCurrency: "Chaos",
      sellCurrency: "Div",
      buyVwap: 300.0, // ~16.3 Div per 1 unit -> exceeds small bank!
      sellVwap: 18.0,
      unitsPerDiv: 0.055,
      goldIntensity: "low",
      spreadPct: 15.0,
      conservativeSpreadPct: 11.0,
      buyVolPerHour: 30000,
      sellVolPerHour: 1500,
      minLegDivEquiv: 1500,
      liquidityTier: "high",
      score: 500
    }
  ];

  const smallBank = { chaos: 100, div: 5, ex: 0, goldMln: 2, targetDiv: 50 };
  const res = buildBankStrategy({
    flips: dupFlips,
    rates: RATES,
    bank: smallBank,
    goldCosts: DEFAULT_GOLD_COSTS,
    strategy: "balance"
  });

  // 1) No duplicate baseItemTypeId across different routes
  const baseIds = res.slots.map((s) => s.item.baseItemTypeId);
  assert.equal(new Set(baseIds).size, baseIds.length);

  // 2) Expensive item (16.3 Div/unit) must NOT be included when bank is ~10.45 Div
  assert.equal(baseIds.includes("expensive-item"), false);

  // 3) Sum of spendDiv across all recommended slots must never exceed baseDiv
  const totalSpendDiv = res.slots.reduce((acc, s) => acc + s.spendDiv, 0);
  assert.ok(
    totalSpendDiv <= res.summary.baseDiv + 1e-6,
    `totalSpendDiv (${totalSpendDiv}) exceeded baseDiv (${res.summary.baseDiv})`
  );
});

test("buildBankStrategy flips Chaos vs Ex verdict when Ex gold cost drops from 120 to 30 even with tight goldLimitPerDiv", () => {
  const bank = { chaos: 1500, div: 70, ex: 0, goldMln: 6.5, targetDiv: 288 };
  const marketFlips = [
    FIXTURE_FLIPS[2], // chaos-to-div: Essence of Horror
    {
      id: "ex-to-div:omen-of-dextral-necromancy",
      route: "ex-to-div",
      baseItemTypeId: "omen-of-dextral-necromancy",
      name: "Omen of Dextral Necromancy",
      category: "ritual",
      categoryLabel: "Омены",
      iconUrl: "https://web.poecdn.com/gen/image/omen-dextral.png",
      buyCurrency: "Ex",
      sellCurrency: "Div",
      buyVwap: 180.0,
      sellVwap: 0.72,
      unitsPerDiv: 1.39,
      goldIntensity: "low",
      spreadPct: 32.5,
      conservativeSpreadPct: 22.0,
      buyVolPerHour: 180000,
      sellVolPerHour: 720,
      minLegDivEquiv: 540,
      liquidityTier: "high",
      score: 320
    }
  ];
  const highEx = buildBankStrategy({
    flips: marketFlips,
    rates: RATES,
    bank,
    goldCosts: { ...DEFAULT_GOLD_COSTS, Ex: 120 },
    strategy: "balance"
  });
  const lowEx = buildBankStrategy({
    flips: marketFlips,
    rates: RATES,
    bank,
    goldCosts: { ...DEFAULT_GOLD_COSTS, Ex: 30 },
    strategy: "balance"
  });

  assert.equal(highEx.comparison.verdict.winner, "chaos");
  assert.notEqual(lowEx.comparison.verdict.winner, "chaos");
});

test("reopenOrderInState rolls back dailyLog profit and count so re-closing never double-counts", () => {
  const orders = [{ id: "o-1", name: "Omen", status: "selling" }];
  const closed1 = closeOrderInState(orders, {}, "o-1", 3.5, "2027-01-01");
  assert.equal(closed1.dailyLog["2027-01-01"].profitDiv, 3.5);
  assert.equal(closed1.dailyLog["2027-01-01"].count, 1);

  const reopened = reopenOrderInState(closed1.orders, "o-1", MAX_SLOTS, closed1.dailyLog);
  assert.equal(reopened.ok, true);
  assert.equal(reopened.dailyLog["2027-01-01"].profitDiv, 0);
  assert.equal(reopened.dailyLog["2027-01-01"].count, 0);

  // Close again with updated actual profit -> must be 4.0 Div and 1 deal (not 7.5 and 2!)
  const closed2 = closeOrderInState(reopened.orders, reopened.dailyLog, "o-1", 4.0, "2027-01-01");
  assert.equal(closed2.dailyLog["2027-01-01"].profitDiv, 4.0);
  assert.equal(closed2.dailyLog["2027-01-01"].count, 1);
});

// =========================================================================
// TDD: Unified 3-currency bankroll, consolidation, and Step 0 Currency Prep
// =========================================================================

test("computeBankSummary returns exact 3-currency equivalents for base and total without double counting", () => {
  const rates = { exPerDiv: 335, chaosPerDiv: 18.8, exPerChaos: 18.4 };
  // 70 Div + 1880 Chaos (100 Div) + 335 Ex (1 Div) = 171 baseDiv; + 10 today = 181 totalDiv
  const summary = computeBankSummary(
    { chaos: 1880, div: 70, ex: 335, goldMln: 6.5, targetDiv: 288 },
    rates,
    10
  );

  assert.ok(Math.abs(summary.baseDiv - 171) < 1e-6);
  assert.ok(Math.abs(summary.totalDiv - 181) < 1e-6);
  assert.ok(Math.abs(summary.baseChaosEquiv - 171 * 18.8) < 1e-4);
  assert.ok(Math.abs(summary.baseExEquiv - 171 * 335) < 1e-4);
  assert.ok(Math.abs(summary.totalChaosEquiv - 181 * 18.8) < 1e-4);
  assert.ok(Math.abs(summary.totalExEquiv - 181 * 335) < 1e-4);

  // Verify no double counting: converting totalChaosEquiv back to Div equals totalDiv
  assert.ok(Math.abs(summary.totalChaosEquiv / rates.chaosPerDiv - summary.totalDiv) < 1e-6);
  assert.ok(Math.abs(summary.totalExEquiv / rates.exPerDiv - summary.totalDiv) < 1e-6);
});

test("consolidateBankToCurrency converts entire bank to Div or Chaos preserving baseDiv within 0.1 Div", () => {
  const rates = { exPerDiv: 335, chaosPerDiv: 18.8, exPerChaos: 18.4 };
  const bank = { chaos: 1500, div: 70, ex: 670, goldMln: 6.5, targetDiv: 288 };
  const beforeDiv = computeBankSummary(bank, rates, 0).baseDiv;

  // Consolidate all to Div (rounded to 0.1)
  const inDiv = consolidateBankToCurrency(bank, rates, "div");
  assert.equal(inDiv.chaos, 0);
  assert.equal(inDiv.ex, 0);
  assert.equal(inDiv.goldMln, 6.5);
  assert.equal(inDiv.targetDiv, 288);
  const afterDivFromDiv = computeBankSummary(inDiv, rates, 0).baseDiv;
  assert.ok(Math.abs(afterDivFromDiv - beforeDiv) <= 0.1, `Expected diff <= 0.1 Div, got ${Math.abs(afterDivFromDiv - beforeDiv)}`);

  // Consolidate all to Chaos (integer)
  const inChaos = consolidateBankToCurrency(bank, rates, "chaos");
  assert.equal(inChaos.div, 0);
  assert.equal(inChaos.ex, 0);
  assert.ok(Number.isInteger(inChaos.chaos));
  const afterDivFromChaos = computeBankSummary(inChaos, rates, 0).baseDiv;
  assert.ok(Math.abs(afterDivFromChaos - beforeDiv) <= 0.1, `Expected diff <= 0.1 Div, got ${Math.abs(afterDivFromChaos - beforeDiv)}`);

  // Guard against zero / negative values
  const zeroBank = consolidateBankToCurrency({ chaos: -50, div: 0, ex: -10, goldMln: 1, targetDiv: 100 }, rates, "div");
  assert.equal(zeroBank.div, 0);
  assert.equal(zeroBank.chaos, 0);
  assert.equal(zeroBank.ex, 0);
});

const PREP_SCENARIO_FLIPS = [
  ...FIXTURE_FLIPS,
  {
    id: "chaos-to-div:omen-of-light",
    route: "chaos-to-div",
    baseItemTypeId: "omen-of-light",
    name: "Omen of Light",
    category: "ritual",
    categoryLabel: "Омены",
    iconUrl: "https://web.poecdn.com/gen/image/omen-light.png",
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    buyVwap: 15.0,
    sellVwap: 0.92,
    unitsPerDiv: 1.08,
    goldIntensity: "low",
    spreadPct: 12.5,
    conservativeSpreadPct: 9.0,
    buyVolPerHour: 6000,
    sellVolPerHour: 350,
    minLegDivEquiv: 320,
    liquidityTier: "high",
    score: 185
  },
  {
    id: "chaos-to-div:liquid-fear",
    route: "chaos-to-div",
    baseItemTypeId: "liquid-fear",
    name: "Liquid Fear",
    category: "delirium",
    categoryLabel: "Эмоции",
    iconUrl: "https://web.poecdn.com/gen/image/liquid-fear.png",
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    buyVwap: 12.0,
    sellVwap: 0.72,
    unitsPerDiv: 1.39,
    goldIntensity: "low",
    spreadPct: 11.0,
    conservativeSpreadPct: 8.2,
    buyVolPerHour: 4800,
    sellVolPerHour: 260,
    minLegDivEquiv: 260,
    liquidityTier: "high",
    score: 170
  },
  {
    id: "div-to-chaos:audience-with-the-king",
    route: "div-to-chaos",
    baseItemTypeId: "audience-with-the-king",
    name: "An Audience with the King",
    category: "fragments",
    categoryLabel: "Фрагменты",
    iconUrl: "https://web.poecdn.com/gen/image/audience.png",
    buyCurrency: "Div",
    sellCurrency: "Chaos",
    buyVwap: 1.0,
    sellVwap: 20.5,
    unitsPerDiv: 1.0,
    goldIntensity: "low",
    spreadPct: 11.7,
    conservativeSpreadPct: 8.5,
    buyVolPerHour: 210,
    sellVolPerHour: 4200,
    minLegDivEquiv: 210,
    liquidityTier: "high",
    score: 190
  }
];

test("buildBankStrategy + computeCurrencyPrep: Divine-only bank (0 C, 150 D, 0 Ex) still builds full grid and recommends Div->Chaos prep lot", () => {
  const bank = { chaos: 0, div: 150, ex: 0, goldMln: 6.5, targetDiv: 288 };
  const plan = buildBankStrategy({
    flips: PREP_SCENARIO_FLIPS,
    rates: RATES,
    bank,
    goldCosts: DEFAULT_GOLD_COSTS,
    strategy: "balance"
  });

  // Grid must still include Chaos -> Div slots despite bank.chaos === 0
  assert.ok(plan.slots.some((s) => s.item.route === "chaos-to-div"));
  assert.ok(plan.slots.length >= 5);

  // Budget invariant: total spendDiv <= 150 Div
  const totalSpendDiv = plan.slots.reduce((acc, s) => acc + s.spendDiv, 0);
  assert.ok(totalSpendDiv <= 150 + 1e-6);

  // Currency prep must detect Chaos deficit and suggest An Audience with the King (div-to-chaos)
  assert.ok(plan.currencyPrep);
  assert.equal(plan.currencyPrep.allCovered, false);
  assert.ok(plan.currencyPrep.needChaos > 0);
  assert.ok(Math.abs(plan.currencyPrep.deficitChaos - plan.currencyPrep.needChaos) < 1e-6);

  const chaosAction = plan.currencyPrep.actions.find((a) => a.currency === "Chaos");
  assert.ok(chaosAction, "Expected Chaos prep action");
  assert.ok(chaosAction.conversionItem);
  assert.equal(chaosAction.conversionItem.route, "div-to-chaos");
  assert.equal(chaosAction.conversionItem.name, "An Audience with the King");
  assert.ok(chaosAction.recommendedQty >= 1);
  assert.ok(chaosAction.divToSpend <= bank.div + 1e-6);
  // Self-consistent conservative output: estOutputAmount == divToSpend * (1 + spreadPct/100) * chaosPerDiv
  const expectedEstChaos = chaosAction.divToSpend * (1 + chaosAction.spreadPct / 100) * RATES.chaosPerDiv;
  assert.ok(
    Math.abs(chaosAction.estOutputAmount - expectedEstChaos) < 1e-4,
    `Expected estOutputAmount ${expectedEstChaos}, got ${chaosAction.estOutputAmount}`
  );
  // An Audience with the King is also in plan.slots -> overlapsWithGrid must be true
  assert.equal(chaosAction.overlapsWithGrid, true);
  assert.ok(chaosAction.overlapNote && chaosAction.overlapNote.includes("Шаг 0"));
  assert.ok(chaosAction.profitText.includes("An Audience with the King"));
  assert.ok(chaosAction.fastText.includes("бирже"));
});

test("buildBankStrategy + computeCurrencyPrep: Chaos-only bank (2800 C, 0 D, 0 Ex) has 0 Chaos deficit, guides on Div, and NEVER advises spending Div", () => {
  const bank = { chaos: 2800, div: 0, ex: 0, goldMln: 6.5, targetDiv: 288 };
  const plan = buildBankStrategy({
    flips: PREP_SCENARIO_FLIPS,
    rates: RATES,
    bank,
    goldCosts: DEFAULT_GOLD_COSTS,
    strategy: "balance"
  });

  const totalSpendDiv = plan.slots.reduce((acc, s) => acc + s.spendDiv, 0);
  assert.ok(totalSpendDiv <= plan.summary.baseDiv + 1e-6);

  assert.equal(plan.currencyPrep.deficitChaos, 0);
  assert.ok(plan.currencyPrep.needDiv > 0);
  assert.ok(plan.currencyPrep.deficitDiv > 0.5);

  const divAction = plan.currencyPrep.actions.find((a) => a.currency === "Div");
  assert.ok(divAction, "Expected Div guidance action when bank.div === 0");
  assert.ok(divAction.profitText.includes("Chaos → Div"));

  // Regression (#36): when bank.div === 0, NO action may suggest a Div-buying conversionItem or spending Div
  for (const act of plan.currencyPrep.actions) {
    assert.equal(act.divToSpend, 0, `Action for ${act.currency} must not advise spending Div when bank.div === 0`);
    assert.equal(act.conversionItem?.buyCurrency === "Div", false, `Action for ${act.currency} must not link a Div-buying conversionItem`);
    assert.equal(act.profitText.includes("Прогони"), false);
    assert.equal(act.fastText.includes("Div →"), false);
  }
});

test("buildBankStrategy + computeCurrencyPrep: Ex-only bank (0 C, 0 D, 50000 Ex) never advises spending absent Div", () => {
  const bank = { chaos: 0, div: 0, ex: 50000, goldMln: 6.5, targetDiv: 288 };
  const plan = buildBankStrategy({
    flips: PREP_SCENARIO_FLIPS,
    rates: RATES,
    bank,
    goldCosts: DEFAULT_GOLD_COSTS,
    strategy: "balance"
  });

  const chaosAction = plan.currencyPrep.actions.find((a) => a.currency === "Chaos");
  assert.ok(chaosAction, "Expected Chaos guidance action for Ex-only bank");
  assert.equal(chaosAction.conversionItem, null);
  assert.equal(chaosAction.recommendedQty, 0);
  assert.equal(chaosAction.divToSpend, 0);
  assert.ok(chaosAction.profitText.includes("Ex → Div"));

  for (const act of plan.currencyPrep.actions) {
    assert.equal(act.divToSpend, 0);
    assert.equal(act.conversionItem?.buyCurrency === "Div", false);
  }
});

test("buildBankStrategy + computeCurrencyPrep: Balanced bank (1500 C, 70 D, 0 Ex) computes exact deficits without double counting", () => {
  const bank = { chaos: 1500, div: 70, ex: 0, goldMln: 6.5, targetDiv: 288 };
  const plan = buildBankStrategy({
    flips: PREP_SCENARIO_FLIPS,
    rates: RATES,
    bank,
    goldCosts: DEFAULT_GOLD_COSTS,
    strategy: "balance"
  });

  const expectedNeedChaos = plan.slots
    .filter((s) => s.item.buyCurrency === "Chaos")
    .reduce((acc, s) => acc + s.spendBuyCur, 0);
  const expectedNeedDiv = plan.slots
    .filter((s) => s.item.buyCurrency === "Div")
    .reduce((acc, s) => acc + s.spendBuyCur, 0);
  const expectedNeedEx = plan.slots
    .filter((s) => s.item.buyCurrency === "Ex")
    .reduce((acc, s) => acc + s.spendBuyCur, 0);

  assert.ok(Math.abs(plan.currencyPrep.needChaos - expectedNeedChaos) < 1e-6);
  assert.ok(Math.abs(plan.currencyPrep.needDiv - expectedNeedDiv) < 1e-6);
  assert.ok(Math.abs(plan.currencyPrep.needEx - expectedNeedEx) < 1e-6);

  assert.ok(Math.abs(plan.currencyPrep.deficitChaos - Math.max(0, expectedNeedChaos - 1500)) < 1e-6);
  assert.ok(Math.abs(plan.currencyPrep.deficitDiv - Math.max(0, expectedNeedDiv - 70)) < 1e-6);
  assert.ok(Math.abs(plan.currencyPrep.deficitEx - expectedNeedEx) < 1e-6);

  // When player has enough of all currencies on hand, allCovered must be true
  const richPrep = computeCurrencyPrep(
    { chaos: 5000, div: 200, ex: 50000 },
    plan.slots,
    PREP_SCENARIO_FLIPS,
    RATES
  );
  assert.equal(richPrep.allCovered, true);
  assert.equal(richPrep.actions.length, 0);
});

// =========================================================================
// TDD: Dense Wall Placement (front vs in-wall), strict integer profit,
// compareWallStrategies, and computeActualProfitFromRevenue
// =========================================================================

test("computeWallPlacement handles all 4 combinations (buy/sell x item-per-cur/cur-per-item) for front and in-wall", () => {
  // in-wall returns wallRate unchanged in all 4 combinations
  assert.equal(computeWallPlacement(12, "item-per-cur", "buy", "in-wall", 1.5), 12);
  assert.equal(computeWallPlacement(2.3, "cur-per-item", "buy", "in-wall", 1.5), 2.3);
  assert.equal(computeWallPlacement(1.25, "cur-per-item", "sell", "in-wall", 1.5), 1.25);
  assert.equal(computeWallPlacement(10.5, "item-per-cur", "sell", "in-wall", 1.5), 10.5);

  // front: buy + item-per-cur -> pay MORE currency per item (12 * 1.015 = 12.18)
  assert.ok(Math.abs(computeWallPlacement(12, "item-per-cur", "buy", "front", 1.5) - 12.18) < 1e-6);

  // front: buy + cur-per-item -> ask FEWER items per 1 cur (2.30 / 1.015)
  assert.ok(Math.abs(computeWallPlacement(2.3, "cur-per-item", "buy", "front", 1.5) - (2.3 / 1.015)) < 1e-6);

  // front: sell + cur-per-item -> offer MORE items per 1 cur (1.25 * 1.015 = 1.26875)
  assert.ok(Math.abs(computeWallPlacement(1.25, "cur-per-item", "sell", "front", 1.5) - (1.25 * 1.015)) < 1e-6);

  // front: sell + item-per-cur -> ask LESS currency per item (10.5 / 1.015)
  assert.ok(Math.abs(computeWallPlacement(10.5, "item-per-cur", "sell", "front", 1.5) - (10.5 / 1.015)) < 1e-6);

  // Invalid inputs -> 0
  assert.equal(computeWallPlacement(0, "item-per-cur", "buy", "front", 1.5), 0);
  assert.equal(computeWallPlacement(-5, "cur-per-item", "sell", "front", 1.5), 0);
});

test("calculateAltTradePlan enforces strict integer wall bypass and computes honest integer-only profit", () => {
  // Honest integer profit case: 45 units at 72 Chaos (3.74 Div at 19.25 C/Div),
  // sell 45 units at 0.14 Div/unit (theoretical 6.30 Div -> integer exchange gives 6 Div).
  // Profit MUST be strictly 6.00 - 3.74 = +2.26 Div, NOT +2.56/+2.65 Div!
  const rates = { exPerDiv: 335, chaosPerDiv: 19.25, exPerChaos: 17.4 };
  const plan = calculateAltTradePlan({
    units: 45,
    buyWallRate: 72 / 45, // 1.6 Chaos/unit -> 45 * 1.6 = 72 Chaos
    buyFmt: "item-per-cur",
    sellWallRate: 45 / 6.3, // 1 Div : 7.1428 items -> theoretical 6.30 Div
    sellFmt: "cur-per-item",
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    mode: "in-wall",
    rates
  });
  assert.equal(plan.valid, true);
  assert.equal(plan.buyOrder.spendInt, 72);
  assert.equal(plan.sellOrder.receiveInt, 6);
  assert.ok(Math.abs(plan.spendDiv - (72 / 19.25)) < 1e-6);
  assert.equal(plan.revenueDiv, 6);
  assert.ok(Math.abs(plan.profitDiv - (6 - 72 / 19.25)) < 1e-6);
  // Confirm ~+2.26 Div (not +2.56 Div from 6.30)
  assert.equal(plan.profitDiv.toFixed(2), "2.26");

  // Strict integer front-of-wall guarantee on tiny stepPct:
  // 20 units at wall 12 Chaos -> 20 * 12.01 = 240.2 -> round=240 would tie wall -> must bump to 241+
  const tinyStep = calculateAltTradePlan({
    units: 20,
    buyWallRate: 12,
    buyFmt: "item-per-cur",
    sellWallRate: 1.25,
    sellFmt: "cur-per-item",
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    mode: "front",
    stepPct: 0.08,
    rates
  });
  assert.equal(tinyStep.valid, true);
  assert.ok(tinyStep.buyOrder.spendInt >= 241, `Expected spendInt >= 241, got ${tinyStep.buyOrder.spendInt}`);
  assert.ok(tinyStep.buyOrder.effectivePricePerUnit > 12);
  // Sell side: 20 units at 1:1.25 = 16 Div -> front MUST be strictly better than 1:1.25 -> 15 Div
  assert.equal(tinyStep.sellOrder.receiveInt, 15);
  assert.ok(tinyStep.sellOrder.effectiveRate > 1.25);
});

test("compareWallStrategies evaluates Omen of Sanctification and Omen of Sinistral Exaltation live cases", () => {
  const rates = { exPerDiv: 335, chaosPerDiv: 19.0, exPerChaos: 17.6 };

  // Case 1: Omen of Sanctification — wall 12 C buy, 1 Div : 1.25 items sell, 20 units
  // in-wall: buy 240 C (12.63 Div), sell 16 Div -> +3.37 Div (+26.7%)
  // front: buy 244 C (12.84 Div), sell 15 Div -> +2.16 Div (+16.8% >= 8% -> "good")
  const sanct = compareWallStrategies({
    units: 20,
    buyWallRate: 12,
    buyFmt: "item-per-cur",
    sellWallRate: 1.25,
    sellFmt: "cur-per-item",
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    stepPct: 1.5,
    rates
  });
  assert.equal(sanct.valid, true);
  assert.equal(sanct.inWall.buyOrder.spendInt, 240);
  assert.equal(sanct.inWall.sellOrder.receiveInt, 16);
  assert.equal(sanct.front.buyOrder.spendInt, 244);
  assert.equal(sanct.front.sellOrder.receiveInt, 15);
  assert.ok(sanct.front.roiPct >= 8);
  assert.equal(sanct.decision.tone, "good");

  // Case 2: Omen of Sinistral Exaltation — sell wall 1:17 on 200 units
  // in-wall: 200/17 = 11.76 -> 12 Div; front: strictly ahead of 1:17 -> 11 Div (1:18.18)
  // Buy at 1 Chaos/unit (200 C = 10.526 Div): in-wall 12 Div (+14.0%), front 203 C (10.684 Div) -> 11 Div (+2.96% < 4%)
  // So front < 4% while inWall >= 8% -> decision.tone === "wall"
  const sinistral = compareWallStrategies({
    units: 200,
    buyWallRate: 1.0,
    buyFmt: "item-per-cur",
    sellWallRate: 17,
    sellFmt: "cur-per-item",
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    stepPct: 1.5,
    rates
  });
  assert.equal(sinistral.valid, true);
  assert.equal(sinistral.inWall.sellOrder.receiveInt, 12);
  assert.equal(sinistral.front.sellOrder.receiveInt, 11);
  assert.ok(sinistral.front.sellOrder.effectiveRate > 17);
  assert.equal(sinistral.decision.tone, "wall");

  // Case 3: Burned spread (<4% even in wall) -> decision.tone === "bad"
  const burned = compareWallStrategies({
    units: 20,
    buyWallRate: 15,
    buyFmt: "item-per-cur",
    sellWallRate: 1.25,
    sellFmt: "cur-per-item",
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    stepPct: 1.5,
    rates
  });
  // 20*15 = 300 C = 15.79 Div; sell 16 Div -> +1.3% < 4%
  assert.equal(burned.valid, true);
  assert.equal(burned.decision.tone, "bad");
});

test("computeActualProfitFromRevenue calculates realized profit in Div for Div, Chaos, and Ex exits", () => {
  const rates = { exPerDiv: 335, chaosPerDiv: 18.8, exPerChaos: 17.8 };

  // Chaos -> Div: sold for 15 Div, cost 12.37 Div -> +2.63 Div
  const divExit = computeActualProfitFromRevenue(
    { buyCurrency: "Chaos", sellCurrency: "Div", costInDiv: 12.37 },
    15,
    rates
  );
  assert.equal(divExit.valid, true);
  assert.equal(divExit.revenueDiv, 15);
  assert.ok(Math.abs(divExit.profitDiv - 2.63) < 1e-6);

  // Div -> Chaos: sold for 430 Chaos (430 / 18.8 = 22.8723 Div), cost 20 Div -> +2.8723 Div
  const chaosExit = computeActualProfitFromRevenue(
    { buyCurrency: "Div", sellCurrency: "Chaos", costInDiv: 20 },
    430,
    rates
  );
  assert.equal(chaosExit.valid, true);
  assert.ok(Math.abs(chaosExit.revenueDiv - (430 / 18.8)) < 1e-6);
  assert.ok(Math.abs(chaosExit.profitDiv - (430 / 18.8 - 20)) < 1e-6);

  // Div -> Ex: sold for 4020 Ex (4020 / 335 = 12 Div), cost 10 Div -> +2 Div
  const exExit = computeActualProfitFromRevenue(
    { buyCurrency: "Div", sellCurrency: "Ex", costInDiv: 10 },
    4020,
    rates
  );
  assert.equal(exExit.valid, true);
  assert.ok(Math.abs(exExit.profitDiv - 2) < 1e-6);

  // Invalid revenue (0, "", whitespace, null, undefined, NaN, negative) -> valid: false
  for (const badVal of [0, "", "   ", null, undefined, NaN, -1]) {
    assert.equal(
      computeActualProfitFromRevenue({ sellCurrency: "Div", costInDiv: 10 }, badVal, rates).valid,
      false,
      `Expected valid:false for revenue=${JSON.stringify(badVal)}`
    );
  }
});

// =========================================================================
// TDD: normalizePersistedBank, computeTurnoverPerMinute,
// estimateOrderFillWindow, and formatUtcHour (date + UTC time)
// =========================================================================

test("normalizePersistedBank preserves 0, decimals, and comma strings while recovering from null/corrupt values", () => {
  const defaults = { chaos: 1500, div: 70, ex: 0, goldMln: 6.5, targetDiv: 288 };

  // Explicit zeros MUST be preserved, never replaced by defaults
  const allZero = normalizePersistedBank(
    { chaos: 0, div: 0, ex: 0, goldMln: 0, targetDiv: 10 },
    defaults
  );
  assert.deepEqual(allZero, { chaos: 0, div: 0, ex: 0, goldMln: 0, targetDiv: 10 });

  // Decimals (dot and comma strings)
  const decimals = normalizePersistedBank(
    { chaos: "0", div: "147.8", ex: "250", goldMln: "6,5", targetDiv: "300" },
    defaults
  );
  assert.deepEqual(decimals, { chaos: 0, div: 147.8, ex: 250, goldMln: 6.5, targetDiv: 300 });

  // Null / empty / NaN / corrupt fields fall back to defaults without breaking valid fields
  const partialCorrupt = normalizePersistedBank(
    { chaos: "", div: null, ex: "abc", goldMln: 0, targetDiv: -5 },
    defaults
  );
  assert.deepEqual(partialCorrupt, { chaos: 1500, div: 70, ex: 0, goldMln: 0, targetDiv: 288 });

  // Null / non-object raw returns defaults clone
  assert.deepEqual(normalizePersistedBank(null, defaults), defaults);
  assert.deepEqual(normalizePersistedBank(undefined, defaults), defaults);
  assert.deepEqual(normalizePersistedBank("broken", defaults), defaults);
});

test("computeTurnoverPerMinute formats <1, 1..10, 10..50, >=50 and guards <=0", () => {
  // <= 0 / invalid
  assert.deepEqual(computeTurnoverPerMinute(0), { unitsPerMin: 0, minsPerUnit: 0, label: "—" });
  assert.deepEqual(computeTurnoverPerMinute(-10), { unitsPerMin: 0, minsPerUnit: 0, label: "—" });
  assert.deepEqual(computeTurnoverPerMinute(NaN), { unitsPerMin: 0, minsPerUnit: 0, label: "—" });

  // < 1 unit/min: 24/h = 0.4/min -> 1 шт / ~2,5 мин
  const slow = computeTurnoverPerMinute(24);
  assert.ok(Math.abs(slow.unitsPerMin - 0.4) < 1e-6);
  assert.ok(Math.abs(slow.minsPerUnit - 2.5) < 1e-6);
  assert.equal(slow.label, "~0,4 шт/мин (1 шт / ~2,5 мин)");

  // 1..10 units/min: 306/h = 5.1/min
  const med = computeTurnoverPerMinute(306);
  assert.ok(Math.abs(med.unitsPerMin - 5.1) < 1e-6);
  assert.equal(med.label, "~5,1 шт/мин");

  // 10..50 units/min: 756/h = 12.6/min
  const fast = computeTurnoverPerMinute(756);
  assert.ok(Math.abs(fast.unitsPerMin - 12.6) < 1e-6);
  assert.equal(fast.label, "~12,6 шт/мин");

  // >= 50 units/min: 3600/h = 60/min (integer)
  const veryFast = computeTurnoverPerMinute(3600);
  assert.equal(veryFast.unitsPerMin, 60);
  assert.equal(veryFast.label, "~60 шт/мин");
});

test("estimateOrderFillWindow computes fill window and 3 integer presets capped at <=25% hourly turnover", () => {
  // Invalid turnover
  const empty = estimateOrderFillWindow(10, 0);
  assert.equal(empty.valid, false);
  assert.deepEqual(empty.presets, []);

  // 600 units/h = 10 units/min.
  // Presets at ~10% share:
  // 15 min: 10 * 15 * 0.10 = 15
  // 30 min: 10 * 30 * 0.10 = 30
  // 1 h:    10 * 60 * 0.10 = 60 (<= 25% of 600 = 150)
  const res = estimateOrderFillWindow(30, 600);
  assert.equal(res.valid, true);
  // At 8-15% of 10/min (0.8..1.5/min): 30 / 1.5 = 20 min, 30 / 0.8 = 37.5 min
  assert.ok(Math.abs(res.minMinutes - 20) < 1e-6);
  assert.ok(Math.abs(res.maxMinutes - 37.5) < 1e-6);
  assert.ok(res.windowLabel.includes("20") && res.windowLabel.includes("38"));
  assert.equal(res.presets.length, 3);
  assert.deepEqual(
    res.presets.map((p) => ({ minutes: p.minutes, qty: p.qty })),
    [
      { minutes: 15, qty: 15 },
      { minutes: 30, qty: 30 },
      { minutes: 60, qty: 60 }
    ]
  );

  // Small turnover: 8 units/h -> 25% cap = 2; presets must be >= 1 and <= 2
  const small = estimateOrderFillWindow(2, 8);
  assert.equal(small.valid, true);
  for (const p of small.presets) {
    assert.ok(Number.isInteger(p.qty) && p.qty >= 1 && p.qty <= 2);
  }
});

test("formatUtcHour formats ISO UTC timestamp as DD.MM.YYYY · HH:MM UTC", () => {
  assert.equal(formatUtcHour("2027-01-01T15:00:00Z"), "01.01.2027 · 15:00 UTC");
  assert.equal(formatUtcHour("2026-12-31T08:05:00Z"), "31.12.2026 · 08:05 UTC");
  assert.equal(formatUtcHour(""), "");
  assert.equal(formatUtcHour("invalid-date"), "");
});

// =========================================================================
// TDD: PoE 2 in-game Alt Ratio format auto-resolution, mirror & inversion guard
// =========================================================================

test("resolveGameRatioFormat matches PoE 2 Currency Exchange Ratio orientation for buy and sell", () => {
  // Buy side (I WANT: Item | I HAVE: Currency)
  assert.equal(resolveGameRatioFormat(12, "buy"), "item-per-cur");     // Omen of Sanctification: 1 : 12
  assert.equal(resolveGameRatioFormat(1, "buy"), "item-per-cur");      // 1 : 1
  assert.equal(resolveGameRatioFormat(0.53, "buy"), "cur-per-item");   // Adaptive Catalyst: 1.90 : 1
  assert.equal(resolveGameRatioFormat(0.025, "buy"), "cur-per-item");  // 40 : 1
  assert.equal(resolveGameRatioFormat(0, "buy"), "item-per-cur");
  assert.equal(resolveGameRatioFormat(-5, "buy"), "item-per-cur");
  assert.equal(resolveGameRatioFormat(NaN, "buy"), "item-per-cur");

  // Sell side (I WANT: Currency | I HAVE: Item)
  assert.equal(resolveGameRatioFormat(0.042, "sell"), "cur-per-item"); // Adaptive Catalyst: 1 : 23.69
  assert.equal(resolveGameRatioFormat(0.8, "sell"), "cur-per-item");   // Sanctification: 1 : 1.25
  assert.equal(resolveGameRatioFormat(1.83, "sell"), "item-per-cur");  // Perfect Iron Rune: 1.83 : 1
  assert.equal(resolveGameRatioFormat(10.5, "sell"), "item-per-cur");  // An Audience: 10.5 : 1
  assert.equal(resolveGameRatioFormat(1, "sell"), "item-per-cur");     // 1 : 1
  assert.equal(resolveGameRatioFormat(0, "sell"), "cur-per-item");
  assert.equal(resolveGameRatioFormat(NaN, "sell"), "cur-per-item");
});

test("formatGameAltMirror mirrors the exact PoE 2 Alt Ratio column for all 4 combinations", () => {
  assert.equal(
    formatGameAltMirror(12, "item-per-cur", "buy", "Chaos"),
    "1 : 12 (1 шт за 12 Chaos)"
  );
  assert.equal(
    formatGameAltMirror(1.9, "cur-per-item", "buy", "Chaos"),
    "1.9 : 1 (1.9 шт за 1 Chaos)"
  );
  assert.equal(
    formatGameAltMirror(23.69, "cur-per-item", "sell", "Div"),
    "1 : 23.69 (1 Div за 23.69 шт)"
  );
  assert.equal(
    formatGameAltMirror(1.83, "item-per-cur", "sell", "Div"),
    "1.83 : 1 (1.83 Div за 1 шт)"
  );
  assert.equal(formatGameAltMirror(0, "item-per-cur", "buy", "Chaos"), "");
  assert.equal(formatGameAltMirror(-3, "cur-per-item", "sell", "Div"), "");
  assert.equal(formatGameAltMirror(NaN, "cur-per-item", "sell", "Div"), "");
});

test("detectInvertedRatioHint catches live Adaptive Catalyst buy inversion and verifies +29%+ profit after switching", () => {
  const rates = { exPerDiv: 335, chaosPerDiv: 18.8, exPerChaos: 17.8 };

  // User types 1.90 into wrong buy format ("item-per-cur") when VWAP is 0.53 Chaos
  const inverted = detectInvertedRatioHint(1.9, "item-per-cur", 0.53, "buy", "Chaos");
  assert.equal(inverted.inverted, true);
  assert.equal(inverted.suggestedFormat, "cur-per-item");
  assert.equal(inverted.suggestedMirror, "1.9 : 1 (1.9 шт за 1 Chaos)");
  assert.ok(Math.abs(inverted.currentPricePerUnit - 1.9) < 1e-6);
  assert.ok(Math.abs(inverted.suggestedPricePerUnit - (1 / 1.9)) < 1e-6);

  // After switching format to "cur-per-item" (keeping 1.90 in the input): hint disappears
  const fixed = detectInvertedRatioHint(1.9, "cur-per-item", 0.53, "buy", "Chaos");
  assert.equal(fixed.inverted, false);

  // Trade plan with fixed format (Adaptive Catalyst: buy 1.90:1 Chaos, sell 1:23.69 Div, 240 units)
  const plan = calculateAltTradePlan({
    units: 240,
    buyWallRate: 1.9,
    buyFmt: "cur-per-item",
    sellWallRate: 23.69,
    sellFmt: "cur-per-item",
    buyCurrency: "Chaos",
    sellCurrency: "Div",
    mode: "front",
    stepPct: 1.5,
    rates
  });
  assert.equal(plan.valid, true);
  assert.ok(plan.profitDiv > 0, `Expected positive profitDiv, got ${plan.profitDiv}`);
  assert.ok(plan.roiPct >= 29, `Expected ROI >= 29%, got ${plan.roiPct}`);
});

test("detectInvertedRatioHint catches sell-side inversion and avoids false positives", () => {
  // Perfect Iron Rune: sell VWAP 1.83 Div, entered 1.83 in wrong "cur-per-item" format
  const sellInv = detectInvertedRatioHint(1.83, "cur-per-item", 1.83, "sell", "Div");
  assert.equal(sellInv.inverted, true);
  assert.equal(sellInv.suggestedFormat, "item-per-cur");
  assert.equal(sellInv.suggestedMirror, "1.83 : 1 (1.83 Div за 1 шт)");

  // Correct format -> not inverted
  assert.equal(detectInvertedRatioHint(1.83, "item-per-cur", 1.83, "sell", "Div").inverted, false);

  // inputRate <= 1.05 -> never triggers
  assert.equal(detectInvertedRatioHint(1.0, "item-per-cur", 0.2, "buy", "Chaos").inverted, false);
  assert.equal(detectInvertedRatioHint(0.53, "item-per-cur", 0.53, "buy", "Chaos").inverted, false);

  // Normal market move close to VWAP -> not inverted
  assert.equal(detectInvertedRatioHint(12.5, "item-per-cur", 12, "buy", "Chaos").inverted, false);

  // Outlier far from VWAP in BOTH formats -> not inverted
  assert.equal(detectInvertedRatioHint(50, "item-per-cur", 10, "buy", "Chaos").inverted, false);

  // Missing / zero VWAP -> not inverted
  assert.equal(detectInvertedRatioHint(1.9, "item-per-cur", 0, "buy", "Chaos").inverted, false);
  assert.equal(detectInvertedRatioHint(1.9, "item-per-cur", NaN, "buy", "Chaos").inverted, false);
});

// =========================================================================
// TDD: Russian item names (nameRu) — subtitle helper, Cyrillic search, orders
// =========================================================================

test("getRuSubtitle returns clean RU subtitle and hides empty or duplicate-of-EN values", () => {
  assert.equal(getRuSubtitle("Adaptive Catalyst", "Адаптивный катализатор"), "Адаптивный катализатор");
  assert.equal(getRuSubtitle("Omen of Sanctification", "  Предзнаменование освящения  "), "Предзнаменование освящения");
  assert.equal(getRuSubtitle("Adaptive Catalyst", ""), "");
  assert.equal(getRuSubtitle("Adaptive Catalyst", null), "");
  assert.equal(getRuSubtitle("Adaptive Catalyst", "Adaptive Catalyst"), "");
  assert.equal(getRuSubtitle("Adaptive Catalyst", "adaptive catalyst"), "");
});

test("filterFlips and filterLiquidPairs match item.nameRu case-insensitively with ё/е folding", () => {
  const ruFlips = [
    {
      ...FIXTURE_FLIPS[0],
      id: "chaos-to-div:adaptive-catalyst",
      route: "chaos-to-div",
      baseItemTypeId: "adaptive-catalyst",
      name: "Adaptive Catalyst",
      nameRu: "Адаптивный катализатор"
    },
    {
      ...FIXTURE_FLIPS[1],
      id: "chaos-to-div:omen-of-sanctification",
      route: "chaos-to-div",
      baseItemTypeId: "omen-of-sanctification",
      name: "Omen of Sanctification",
      nameRu: "Предзнаменование освящения"
    },
    {
      ...FIXTURE_FLIPS[2],
      id: "chaos-to-div:uncut-skill-gem-20",
      route: "chaos-to-div",
      baseItemTypeId: "uncut-skill-gem-20",
      name: "Uncut Skill Gem (Level 20)",
      nameRu: "Неогранённый камень умений (Ур. 20)"
    }
  ];

  assert.equal(filterFlips(ruFlips, { search: "Адаптивный катализатор" }).length, 1);
  assert.equal(filterFlips(ruFlips, { search: "адаптивный" })[0].baseItemTypeId, "adaptive-catalyst");
  assert.equal(filterFlips(ruFlips, { search: "освящения" })[0].baseItemTypeId, "omen-of-sanctification");
  assert.equal(filterFlips(ruFlips, { search: "ОСВЯЩЕНИЯ" })[0].baseItemTypeId, "omen-of-sanctification");
  assert.equal(filterFlips(ruFlips, { search: "Sanctification" })[0].baseItemTypeId, "omen-of-sanctification");
  assert.equal(filterFlips(ruFlips, { search: "неограненный" })[0].baseItemTypeId, "uncut-skill-gem-20");

  const ruPairs = [
    {
      ...FIXTURE_LIQUID_PAIRS[0],
      name: "Omen of Sanctification",
      nameRu: "Предзнаменование освящения"
    }
  ];
  assert.equal(filterLiquidPairs(ruPairs, { search: "освящения" }).length, 1);
  assert.equal(filterLiquidPairs(ruPairs, { search: "Адаптивный" }).length, 0);
});

test("addOrderToState preserves nameRu field on stored orders", () => {
  const res = addOrderToState([], {
    id: "ord-ru-1",
    name: "Adaptive Catalyst",
    nameRu: "Адаптивный катализатор",
    status: "buying"
  });
  assert.equal(res.ok, true);
  assert.equal(res.orders[0].name, "Adaptive Catalyst");
  assert.equal(res.orders[0].nameRu, "Адаптивный катализатор");
});

test("computeLegTurnovers calculates both legs in item units & currencies and identifies bottleneckLeg", () => {
  // Gemcutter's Prism: buy 59007 / 3.0781 = 19169.94/h, sell 278 / 0.01431 = 19426.97/h -> bottleneckLeg = "buy"
  const gemLegs = computeLegTurnovers(FIXTURE_FLIPS[0]);
  assert.equal(gemLegs.buyCurrency, "Ex");
  assert.equal(gemLegs.sellCurrency, "Div");
  assert.equal(gemLegs.buyCurrencyVol, 59007);
  assert.equal(gemLegs.sellCurrencyVol, 278);
  assert.ok(Math.abs(gemLegs.buyUnitsPerHour - 59007 / 3.0781) < 1e-2);
  assert.ok(Math.abs(gemLegs.buyUnitsPerMin - (59007 / 3.0781) / 60) < 1e-3);
  assert.ok(Math.abs(gemLegs.sellUnitsPerHour - 278 / 0.01431) < 1e-2);
  assert.ok(Math.abs(gemLegs.sellUnitsPerMin - (278 / 0.01431) / 60) < 1e-3);
  assert.equal(gemLegs.bottleneckLeg, "buy");

  // Essence of Horror: buy 8500 / 20 = 425/h, sell 410 / 1.24 = 330.645/h -> bottleneckLeg = "sell"
  const horrorLegs = computeLegTurnovers(FIXTURE_FLIPS[2]);
  assert.equal(horrorLegs.buyCurrency, "Chaos");
  assert.equal(horrorLegs.sellCurrency, "Div");
  assert.ok(Math.abs(horrorLegs.buyUnitsPerHour - 425) < 1e-6);
  assert.ok(Math.abs(horrorLegs.sellUnitsPerHour - 410 / 1.24) < 1e-2);
  assert.equal(horrorLegs.bottleneckLeg, "sell");

  // Liquid Ex pair shape
  const pairLegs = computeLegTurnovers(FIXTURE_LIQUID_PAIRS[0]);
  assert.equal(pairLegs.buyCurrency, "Ex");
  assert.equal(pairLegs.sellCurrency, "Div");
  assert.equal(pairLegs.buyCurrencyVol, 59007);
  assert.equal(pairLegs.sellCurrencyVol, 278);
  assert.equal(pairLegs.bottleneckLeg, "buy");

  // Null / invalid guard
  const empty = computeLegTurnovers(null);
  assert.equal(empty.buyUnitsPerHour, 0);
  assert.equal(empty.sellUnitsPerHour, 0);
  assert.equal(empty.bottleneckLeg, null);
});

test("humanizeItemName splits raw PascalCase IDs and preserves normal item names", () => {
  assert.equal(humanizeItemName("ConquerorsReforgeMaraketh"), "Conquerors Reforge Maraketh");
  assert.equal(humanizeItemName("OmenOfLight"), "Omen Of Light");
  assert.equal(humanizeItemName("Gemcutter's Prism"), "Gemcutter's Prism");
  assert.equal(humanizeItemName("An Audience with the King"), "An Audience with the King");
  assert.equal(humanizeItemName("Uncut Skill Gem (Level 20)"), "Uncut Skill Gem (Level 20)");
  assert.equal(humanizeItemName("Divine"), "Divine");
  assert.equal(humanizeItemName(""), "");
  assert.equal(humanizeItemName(null), "");
});

test("safeIconUrl normalizes accidental double slashes after CDN origin", () => {
  assert.equal(
    safeIconUrl("https://web.poecdn.com//gen/image/test.png"),
    "https://web.poecdn.com/gen/image/test.png"
  );
  assert.equal(
    safeIconUrl("https://cdn.poe2scout.com///currency/divine.png"),
    "https://cdn.poe2scout.com/currency/divine.png"
  );
});
