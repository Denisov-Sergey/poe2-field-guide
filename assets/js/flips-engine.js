/**
 * Pure ESM engine for Currency Exchange Flips (Свап валюты).
 * Handles filtering, sorting, cross-currency & in-pair trade calculation,
 * relative snapshot freshness formatting, and strict icon URL allowlisting.
 */

export const FALLBACK_ICON_URL = "./assets/icons/divine.png";

export const MAX_SLOTS = 10;

export const DEFAULT_GOLD_COSTS = Object.freeze({
  Ex: 120,
  Chaos: 160,
  Div: 800,
  item: 300
});

export const CURRENCY_ICONS = Object.freeze({
  Div: "./assets/icons/divine.png",
  Chaos: "./assets/icons/chaos.png",
  Ex: "./assets/icons/exalted-orb.png"
});

export function currencyIconUrl(currency) {
  return CURRENCY_ICONS[currency] || FALLBACK_ICON_URL;
}

const GOLD_RANK = {
  high: 3,
  medium: 2,
  low: 1
};

function normalizeQuery(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\s+/g, " ");
}

function matchesSearch(item, normalizedQuery) {
  if (!normalizedQuery) return true;
  const haystack = normalizeQuery(
    `${item?.name ?? ""} ${item?.nameRu ?? ""} ${item?.categoryLabel ?? ""} ${item?.category ?? ""} ${item?.baseItemTypeId ?? ""}`
  );
  return haystack.includes(normalizedQuery);
}

/**
 * Return clean Russian subtitle for an item, or "" if empty/missing or equal to EN name.
 */
export function getRuSubtitle(name, nameRu) {
  const ru = String(nameRu ?? "").trim();
  if (!ru) return "";
  const en = String(name ?? "").trim();
  if (en && ru.toLowerCase() === en.toLowerCase()) return "";
  return ru;
}

/**
 * Turn raw single-token PascalCase/camelCase IDs (e.g. "ConquerorsReforgeMaraketh")
 * into readable space-separated words ("Conquerors Reforge Maraketh").
 * Normal names with spaces, punctuation, or single words are returned unchanged.
 */
export function humanizeItemName(name) {
  const raw = String(name ?? "").trim();
  if (!raw) return "";
  if (/^[A-Za-z][A-Za-z0-9]+$/.test(raw) && /[a-z0-9][A-Z]/.test(raw)) {
    return raw
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .trim();
  }
  return raw;
}

/**
 * Filter cross-currency flips by route, category, liquidity tier, gold intensity, and search query.
 */
export function filterFlips(flips, options = {}) {
  if (!Array.isArray(flips)) return [];
  const {
    route = "all",
    category = "all",
    liquidity = "all",
    goldOnly = false,
    search = ""
  } = options || {};

  const query = normalizeQuery(search);

  return flips.filter((item) => {
    if (!item || typeof item !== "object") return false;
    if (route && route !== "all" && item.route !== route) return false;
    if (category && category !== "all" && item.category !== category) return false;
    if (liquidity && liquidity !== "all" && item.liquidityTier !== liquidity) return false;
    if (goldOnly && item.goldIntensity !== "high") return false;
    if (!matchesSearch(item, query)) return false;
    return true;
  });
}

/**
 * Sort flips without mutating input array.
 * Supported sortBy values: "score" | "spread" | "liquidity" | "gold".
 */
export function sortFlips(flips, sortBy = "score") {
  if (!Array.isArray(flips)) return [];
  const copy = flips.slice();

  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : -Infinity);

  copy.sort((a, b) => {
    if (sortBy === "spread") {
      const aSpread = num(a?.conservativeSpreadPct ?? a?.spreadPct);
      const bSpread = num(b?.conservativeSpreadPct ?? b?.spreadPct);
      if (bSpread !== aSpread) return bSpread - aSpread;
      return num(b?.score) - num(a?.score);
    }

    if (sortBy === "liquidity") {
      const aLiq = num(a?.minLegDivEquiv);
      const bLiq = num(b?.minLegDivEquiv);
      if (bLiq !== aLiq) return bLiq - aLiq;
      return num(b?.score) - num(a?.score);
    }

    if (sortBy === "gold") {
      const aRank = GOLD_RANK[a?.goldIntensity] || 0;
      const bRank = GOLD_RANK[b?.goldIntensity] || 0;
      if (bRank !== aRank) return bRank - aRank;
      const aUnits = num(a?.unitsPerDiv);
      const bUnits = num(b?.unitsPerDiv);
      if (bUnits !== aUnits) return bUnits - aUnits;
      return num(b?.score) - num(a?.score);
    }

    // Default: "score"
    const scoreDiff = num(b?.score) - num(a?.score);
    if (scoreDiff !== 0) return scoreDiff;
    const spreadDiff = num(b?.conservativeSpreadPct) - num(a?.conservativeSpreadPct);
    if (spreadDiff !== 0) return spreadDiff;
    return num(b?.minLegDivEquiv) - num(a?.minLegDivEquiv);
  });

  return copy;
}

/**
 * Filter liquid Exalt pairs for the in-pair flip tab.
 */
export function filterLiquidPairs(pairs, options = {}) {
  if (!Array.isArray(pairs)) return [];
  const {
    category = "all",
    liquidity = "all",
    goldOnly = false,
    search = ""
  } = options || {};

  const query = normalizeQuery(search);

  return pairs.filter((item) => {
    if (!item || typeof item !== "object") return false;
    if (category && category !== "all" && item.category !== category) return false;
    if (liquidity && liquidity !== "all" && item.liquidityTier !== liquidity) return false;
    if (goldOnly && item.goldIntensity !== "high") return false;
    if (!matchesSearch(item, query)) return false;
    return true;
  });
}

function currencyPerDiv(currency, rates) {
  if (currency === "Div") return 1;
  if (currency === "Ex") {
    const r = Number(rates?.exPerDiv);
    return Number.isFinite(r) && r > 0 ? r : NaN;
  }
  if (currency === "Chaos") {
    const r = Number(rates?.chaosPerDiv);
    return Number.isFinite(r) && r > 0 ? r : NaN;
  }
  return NaN;
}

/**
 * Calculate live order-book trade plan for both cross-currency flips
 * (Ex -> Div, Chaos -> Div, Div -> Ex, Div -> Chaos) and in-pair flips (Ex -> Ex, Chaos -> Chaos, Div -> Div).
 */
export function calculateTradePlan({
  budgetAmount,
  buyCurrency,
  sellCurrency,
  buyPrice,
  sellPrice,
  rates
} = {}) {
  const invalid = {
    units: 0,
    spendAmount: 0,
    revenueAmount: 0,
    profitInBuyCurrency: 0,
    profitInDiv: 0,
    roiPct: 0,
    valid: false
  };

  const budget = Number(budgetAmount);
  const buy = Number(buyPrice);
  const sell = Number(sellPrice);

  if (!Number.isFinite(budget) || budget <= 0) return invalid;
  if (!Number.isFinite(buy) || buy <= 0) return invalid;
  if (!Number.isFinite(sell) || sell <= 0) return invalid;

  const buyPerDiv = currencyPerDiv(buyCurrency, rates);
  const sellPerDiv = currencyPerDiv(sellCurrency, rates);
  if (!Number.isFinite(buyPerDiv) || !Number.isFinite(sellPerDiv)) return invalid;

  const units = Math.floor(budget / buy);
  if (!Number.isFinite(units) || units <= 0) return invalid;

  const spendAmount = units * buy;
  const revenueAmount = units * sell;

  let revenueInBuyCurrency;
  let profitInDiv;

  if (buyCurrency === sellCurrency) {
    revenueInBuyCurrency = revenueAmount;
    const profitInBuy = revenueInBuyCurrency - spendAmount;
    profitInDiv = profitInBuy / buyPerDiv;
    const roiPct = spendAmount > 0 ? (profitInBuy / spendAmount) * 100 : 0;
    return {
      units,
      spendAmount,
      revenueAmount,
      profitInBuyCurrency: profitInBuy,
      profitInDiv,
      roiPct,
      valid: true
    };
  }

  // Convert revenue from sellCurrency to Div, then to buyCurrency
  const spendInDiv = spendAmount / buyPerDiv;
  const revenueInDiv = revenueAmount / sellPerDiv;
  revenueInBuyCurrency = revenueInDiv * buyPerDiv;

  const profitInBuyCurrency = revenueInBuyCurrency - spendAmount;
  profitInDiv = revenueInDiv - spendInDiv;
  const roiPct = spendAmount > 0 ? (profitInBuyCurrency / spendAmount) * 100 : 0;

  return {
    units,
    spendAmount,
    revenueAmount,
    profitInBuyCurrency,
    profitInDiv,
    roiPct,
    valid: true
  };
}

/**
 * Format snapshot timestamp as human-readable Russian relative age.
 */
export function formatRelativeAge(hourIsoUtc, nowMs = Date.now()) {
  if (!hourIsoUtc || typeof hourIsoUtc !== "string") return "время неизвестно";
  const ts = Date.parse(hourIsoUtc);
  if (!Number.isFinite(ts) || !Number.isFinite(nowMs)) return "время неизвестно";

  const diffMin = Math.max(0, Math.round((nowMs - ts) / 60000));
  if (diffMin < 5) return "только что";
  if (diffMin < 50) return `~${diffMin} мин назад`;
  if (diffMin < 90) return "~1 ч назад";
  if (diffMin < 24 * 60) {
    const hours = Math.round(diffMin / 60);
    return `${hours} ч назад`;
  }
  const days = Math.round(diffMin / (24 * 60));
  return `${days} дн назад`;
}

/**
 * Allow only safe local icon paths (./assets/icons/... without ..)
 * or trusted HTTPS CDNs (web.poecdn.com, cdn.poe2scout.com).
 * Normalizes accidental double slashes after the origin (e.g. https://web.poecdn.com//gen/...).
 */
export function safeIconUrl(url) {
  if (typeof url !== "string") return FALLBACK_ICON_URL;
  const trimmed = url.trim();
  if (!trimmed) return FALLBACK_ICON_URL;

  if (trimmed.startsWith("./assets/icons/")) {
    if (trimmed.includes("..") || trimmed.includes("\\") || /[\r\n\t]/.test(trimmed)) {
      return FALLBACK_ICON_URL;
    }
    return trimmed;
  }

  const normalized = trimmed.replace(/^(https?:\/\/[^/]+)\/\/+/, "$1/");
  try {
    const parsed = new URL(normalized);
    if (
      parsed.protocol === "https:" &&
      (parsed.hostname === "web.poecdn.com" || parsed.hostname === "cdn.poe2scout.com")
    ) {
      return parsed.href;
    }
  } catch {
    return FALLBACK_ICON_URL;
  }

  return FALLBACK_ICON_URL;
}

/**
 * Compute narrow-leg hourly turnover in item units/hour.
 * Guards against zero, NaN, and missing fields.
 */
export function narrowUnitsPerHour(item) {
  if (!item || typeof item !== "object") return 0;

  if (Number.isFinite(item.buyVolPerHour) && Number.isFinite(item.sellVolPerHour)) {
    const buyVol = Number(item.buyVolPerHour);
    const buyPrice = Number(item.buyVwap);
    const sellVol = Number(item.sellVolPerHour);
    const sellPrice = Number(item.sellVwap);
    if (buyVol <= 0 || buyPrice <= 0 || sellVol <= 0 || sellPrice <= 0) return 0;
    const buyUnits = buyVol / buyPrice;
    const sellUnits = sellVol / sellPrice;
    if (!Number.isFinite(buyUnits) || !Number.isFinite(sellUnits)) return 0;
    return Math.min(buyUnits, sellUnits);
  }

  // Liquid Ex pair shape
  const exVol = Number(item.exVolPerHour);
  const exPrice = Number(item.exVwap);
  const divVol = Number(item.divVolPerHour);
  const divPrice = Number(item.divVwap);
  const exUnits = exVol > 0 && exPrice > 0 ? exVol / exPrice : 0;
  const divUnits = divVol > 0 && divPrice > 0 ? divVol / divPrice : 0;
  if (exUnits > 0 && divUnits > 0) return Math.min(exUnits, divUnits);
  return exUnits || divUnits || 0;
}

/**
 * Adaptive rate formatter for numeric inputs:
 * - values >= 1: up to 2 decimals without trailing zeroes
 * - values in [0.01, 1): up to 4 decimals without trailing zeroes
 * - values < 0.01: 4 significant digits without scientific notation (so +1% always shifts)
 */
export function formatRateInput(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return "";
  let decimals = 2;
  if (n < 0.01) {
    const exp = Math.floor(Math.log10(n));
    decimals = Math.min(8, Math.max(4, 3 - exp));
  } else if (n < 1) {
    decimals = 4;
  }
  return n.toFixed(decimals).replace(/\.?0+$/, "");
}

/**
 * Shift buy rate +pct% ahead of competing wall:
 * - "item-per-cur" (1 item : X cur) -> pay more currency per item
 * - "cur-per-item" (1 cur : X item) -> ask fewer items per 1 currency
 */
export function bumpBuyPrice(rate, format = "item-per-cur", pct = 1) {
  const r = Number(rate);
  const p = Number(pct);
  if (!Number.isFinite(r) || r <= 0 || !Number.isFinite(p)) return 0;
  const factor = 1 + p / 100;
  if (factor <= 0) return r;
  return format === "cur-per-item" ? r / factor : r * factor;
}

/**
 * Compute zero-profit breakeven price in sellCurrency and in "1 sellCur : X items" format.
 */
export function computeBreakeven({ units, spendAmount, buyCurrency, sellCurrency, rates } = {}) {
  const invalid = {
    valid: false,
    costInDiv: 0,
    costInSellCurrency: 0,
    pricePerUnitInSell: 0,
    unitsPerSellUnit: 0
  };
  const u = Number(units);
  const spend = Number(spendAmount);
  if (!Number.isFinite(u) || u <= 0 || !Number.isFinite(spend) || spend <= 0) return invalid;

  const buyPerDiv = currencyPerDiv(buyCurrency, rates);
  const sellPerDiv = currencyPerDiv(sellCurrency, rates);
  if (!Number.isFinite(buyPerDiv) || !Number.isFinite(sellPerDiv)) return invalid;

  const costInDiv = spend / buyPerDiv;
  const costInSellCurrency = buyCurrency === sellCurrency ? spend : costInDiv * sellPerDiv;
  const pricePerUnitInSell = costInSellCurrency / u;
  const unitsPerSellUnit = pricePerUnitInSell > 0 ? 1 / pricePerUnitInSell : 0;

  return {
    valid: true,
    costInDiv,
    costInSellCurrency,
    pricePerUnitInSell,
    unitsPerSellUnit
  };
}

/**
 * Generate exact integer I WANT / I HAVE pair and 2 distinct clickable integer alternatives.
 * side="buy": I WANT = units (item), I HAVE = currency
 * side="sell": I WANT = currency, I HAVE = units (item)
 */
export function computeWholeOrderPairs({ side = "sell", units, pricePerUnit } = {}) {
  const u = Math.floor(Number(units));
  const p = Number(pricePerUnit);
  if (!Number.isFinite(u) || u <= 0 || !Number.isFinite(p) || p <= 0) {
    return { valid: false, exact: null, alternatives: [] };
  }

  const rawCurrency = u * p;
  const exactCurrency = Math.max(1, Math.round(rawCurrency));

  const buildPair = (qty, curAmt) => {
    const effPrice = curAmt / qty;
    return side === "buy"
      ? { want: qty, have: curAmt, units: qty, currencyAmount: curAmt, pricePerUnit: effPrice }
      : { want: curAmt, have: qty, units: qty, currencyAmount: curAmt, pricePerUnit: effPrice };
  };

  const exact = buildPair(u, exactCurrency);
  const alternatives = [];
  const seen = new Set([`${exact.want}:${exact.have}`]);

  const tryAdd = (qty, curAmt) => {
    if (alternatives.length >= 2) return;
    const q = Math.round(qty);
    const c = Math.round(curAmt);
    if (q < 1 || c < 1) return;
    const pair = buildPair(q, c);
    const key = `${pair.want}:${pair.have}`;
    if (seen.has(key)) return;
    seen.add(key);
    alternatives.push(pair);
  };

  if (side === "sell") {
    // 1) Slightly faster sell (-1 currency or +1 item if currency == 1)
    if (exactCurrency > 1) {
      tryAdd(u, exactCurrency - 1);
    } else {
      tryAdd(u + 1, exactCurrency);
    }
    // 2) Slightly higher margin (+1 currency)
    tryAdd(u, exactCurrency + 1);
    // Fallback if still < 2
    tryAdd(Math.max(1, u - 1), exactCurrency);
    tryAdd(u + 2, exactCurrency + 1);
  } else {
    // Buy side alternatives: slightly cheaper / slightly higher currency
    if (exactCurrency > 1) {
      tryAdd(u, exactCurrency - 1);
    }
    tryAdd(u, exactCurrency + 1);
    tryAdd(u + 1, Math.max(1, Math.round((u + 1) * p)));
  }

  return { valid: true, exact, alternatives };
}

/**
 * Evaluate market share of a trade batch relative to narrow hourly turnover.
 */
export function computeMarketShare(units, narrowUnitsPerHr) {
  const u = Number(units);
  const hourly = Number(narrowUnitsPerHr);
  if (!Number.isFinite(u) || u <= 0 || !Number.isFinite(hourly) || hourly <= 0) {
    return { sharePct: null, tier: "unknown", label: "Оборот неизвестен" };
  }
  const sharePct = (u / hourly) * 100;
  if (sharePct <= 10) {
    return { sharePct, tier: "fast", label: "быстро уйдёт" };
  }
  if (sharePct <= 20) {
    return { sharePct, tier: "medium", label: "средняя скорость" };
  }
  return { sharePct, tier: "slow", label: "уйдёт медленно — лучше уменьшить партию" };
}

/**
 * ROI traffic light: >=10% green, 4-9.99% yellow, 0-3.99% orange, <0% red.
 */
export function getRoiTrafficLight(roiPct) {
  const r = Number(roiPct);
  if (!Number.isFinite(r)) return { level: "neutral", emoji: "⚪", label: "Нет расчёта" };
  if (r >= 10) return { level: "green", emoji: "🟢", label: "Отличный спред" };
  if (r >= 4) return { level: "yellow", emoji: "🟡", label: "Рабочий спред" };
  if (r >= 0) return { level: "orange", emoji: "🟠", label: "Тонкий спред" };
  return { level: "red", emoji: "🔴", label: "В минус" };
}

/**
 * Estimate total gold spent per full trading round (buy + sell + currency refill leg).
 */
export function estimateRoundGoldCost({
  units,
  spendAmount,
  buyCurrency,
  revenueAmount,
  sellCurrency,
  goldCosts = DEFAULT_GOLD_COSTS
} = {}) {
  const gc = {
    Ex: Number(goldCosts?.Ex) >= 0 ? Number(goldCosts.Ex) : DEFAULT_GOLD_COSTS.Ex,
    Chaos: Number(goldCosts?.Chaos) >= 0 ? Number(goldCosts.Chaos) : DEFAULT_GOLD_COSTS.Chaos,
    Div: Number(goldCosts?.Div) >= 0 ? Number(goldCosts.Div) : DEFAULT_GOLD_COSTS.Div,
    item: Number(goldCosts?.item) >= 0 ? Number(goldCosts.item) : DEFAULT_GOLD_COSTS.item
  };
  const u = Math.max(0, Number(units) || 0);
  const spend = Math.max(0, Number(spendAmount) || 0);
  const rev = Math.max(0, Number(revenueAmount) || 0);

  const buyLegGold = u * gc.item;
  const sellLegGold = rev * (gc[sellCurrency] ?? gc.Div);
  // Refill cost for obtaining buyCurrency (Ex/Chaos) on return leg
  const refillGold = buyCurrency === "Ex" || buyCurrency === "Chaos" ? spend * (gc[buyCurrency] ?? 0) : 0;
  const totalGold = buyLegGold + sellLegGold + refillGold;

  return {
    buyLegGold,
    sellLegGold,
    refillGold,
    totalGold
  };
}

/**
 * Summarize player's bankroll in Divine equivalent, progress toward target, and gold budget per +1 Div.
 */
export function computeBankSummary(bank = {}, rates = {}, todayEarnedDiv = 0) {
  const chaos = Math.max(0, Number(bank.chaos) || 0);
  const div = Math.max(0, Number(bank.div) || 0);
  const ex = Math.max(0, Number(bank.ex) || 0);
  const goldMln = Math.max(0, Number(bank.goldMln) || 0);
  const targetDiv = Math.max(0, Number(bank.targetDiv) || 0);
  const earned = Number.isFinite(Number(todayEarnedDiv)) ? Number(todayEarnedDiv) : 0;

  const chaosPerDiv = currencyPerDiv("Chaos", rates) || 18.8;
  const exPerDiv = currencyPerDiv("Ex", rates) || 335;

  const chaosInDiv = chaos / chaosPerDiv;
  const exInDiv = ex / exPerDiv;
  const baseDiv = div + chaosInDiv + exInDiv;
  const totalDiv = baseDiv + earned;
  const baseChaosEquiv = baseDiv * chaosPerDiv;
  const baseExEquiv = baseDiv * exPerDiv;
  const totalChaosEquiv = totalDiv * chaosPerDiv;
  const totalExEquiv = totalDiv * exPerDiv;
  const remainingDiv = Math.max(0, targetDiv - totalDiv);
  const progressPct = targetDiv > 0 ? Math.min(100, Math.max(0, (totalDiv / targetDiv) * 100)) : 100;
  const goldTotal = goldMln * 1_000_000;
  const goldLimitPerDiv = remainingDiv > 0 ? goldTotal / remainingDiv : goldTotal;

  return {
    chaosInDiv,
    exInDiv,
    baseDiv,
    baseChaosEquiv,
    baseExEquiv,
    todayEarnedDiv: earned,
    totalDiv,
    totalChaosEquiv,
    totalExEquiv,
    remainingDiv,
    progressPct,
    goldTotal,
    goldLimitPerDiv
  };
}

/**
 * Consolidate entire bankroll (Chaos + Div + Ex) into a single currency ("div" or "chaos")
 * without double counting, preserving baseDiv within <= 0.1 Div.
 */
export function consolidateBankToCurrency(bank = {}, rates = {}, targetCurrency = "div") {
  const safeBank = bank && typeof bank === "object" ? bank : {};
  const chaos = Math.max(0, Number(safeBank.chaos) || 0);
  const div = Math.max(0, Number(safeBank.div) || 0);
  const ex = Math.max(0, Number(safeBank.ex) || 0);

  const chaosPerDiv = currencyPerDiv("Chaos", rates) || 18.8;
  const exPerDiv = currencyPerDiv("Ex", rates) || 335;
  const baseDiv = div + chaos / chaosPerDiv + ex / exPerDiv;

  const target = String(targetCurrency || "div").trim().toLowerCase();
  if (target === "chaos") {
    return {
      ...safeBank,
      chaos: Math.max(0, Math.round(baseDiv * chaosPerDiv)),
      div: 0,
      ex: 0
    };
  }

  return {
    ...safeBank,
    chaos: 0,
    div: Math.max(0, Math.round(baseDiv * 10) / 10),
    ex: 0
  };
}

const PREFERRED_DIV_TO_CHAOS = ["an audience with the king", "liquid verisium"];

function pickBestConversionLot(flips, route) {
  const candidates = sortFlips(
    (Array.isArray(flips) ? flips : []).filter(
      (f) =>
        f &&
        f.route === route &&
        narrowUnitsPerHour(f) > 0 &&
        Number(f.buyVwap) > 0 &&
        Number(f.sellVwap) > 0
    ),
    "score"
  );
  if (candidates.length === 0) return null;
  if (route === "div-to-chaos") {
    candidates.sort((a, b) => {
      const aPref = PREFERRED_DIV_TO_CHAOS.includes(String(a.name || "").toLowerCase()) ? 1 : 0;
      const bPref = PREFERRED_DIV_TO_CHAOS.includes(String(b.name || "").toLowerCase()) ? 1 : 0;
      if (bPref !== aPref) return bPref - aPref;
      return (Number(b.score) || 0) - (Number(a.score) || 0);
    });
  }
  return candidates[0];
}

/**
 * Step 0 Currency Prep: compares required entry currencies across recommended slots
 * against what the player currently holds on hand, and suggests profitable conversion routes.
 */
export function computeCurrencyPrep(bank = {}, slots = [], flips = [], rates = {}) {
  const haveChaos = Math.max(0, Number(bank?.chaos) || 0);
  const haveDiv = Math.max(0, Number(bank?.div) || 0);
  const haveEx = Math.max(0, Number(bank?.ex) || 0);

  const chaosPerDiv = currencyPerDiv("Chaos", rates) || 18.8;
  const exPerDiv = currencyPerDiv("Ex", rates) || 335;

  let needChaos = 0;
  let needDiv = 0;
  let needEx = 0;

  for (const slot of Array.isArray(slots) ? slots : []) {
    const cur = slot?.item?.buyCurrency;
    const spend = Math.max(0, Number(slot?.spendBuyCur) || 0);
    if (cur === "Chaos") needChaos += spend;
    else if (cur === "Div") needDiv += spend;
    else if (cur === "Ex") needEx += spend;
  }

  const deficitChaos = Math.max(0, needChaos - haveChaos);
  const deficitChaosDiv = deficitChaos / chaosPerDiv;
  const deficitEx = Math.max(0, needEx - haveEx);
  const deficitExDiv = deficitEx / exPerDiv;
  const deficitDiv = Math.max(0, needDiv - haveDiv);

  const DEFICIT_THRESHOLD_DIV = 0.5;
  const actions = [];
  const slotBaseIds = new Set(
    (Array.isArray(slots) ? slots : [])
      .map((s) => s?.item?.baseItemTypeId || s?.item?.id)
      .filter(Boolean)
  );
  let availDivForPrep = haveDiv;

  if (deficitChaosDiv > DEFICIT_THRESHOLD_DIV) {
    if (availDivForPrep < DEFICIT_THRESHOLD_DIV) {
      actions.push({
        currency: "Chaos",
        deficitAmount: deficitChaos,
        deficitDiv: deficitChaosDiv,
        conversionItem: null,
        recommendedQty: 0,
        divToSpend: 0,
        estOutputAmount: 0,
        estBonusDiv: 0,
        spreadPct: 0,
        overlapsWithGrid: false,
        overlapNote: "",
        profitText:
          "На руках нет Div для конвертации Div → Chaos: сначала запусти слоты Ex → Div на свои Ex (либо обменяй часть Ex → Chaos напрямую на бирже).",
        fastText: ""
      });
    } else {
      const budgetDiv = Math.min(deficitChaosDiv, availDivForPrep);
      const lot = pickBestConversionLot(flips, "div-to-chaos");
      const buyVwap = lot ? Number(lot.buyVwap) : 0;
      const maxUnitsByAvail = buyVwap > 0 ? Math.floor(availDivForPrep / buyVwap) : 0;
      const desiredUnits = buyVwap > 0 ? Math.max(1, Math.round(budgetDiv / buyVwap)) : 0;
      const recommendedQty = maxUnitsByAvail >= 1 ? Math.min(desiredUnits, maxUnitsByAvail) : 0;

      if (lot && recommendedQty >= 1) {
        const spreadPct = Math.max(0, Number(lot.conservativeSpreadPct ?? lot.spreadPct) || 0);
        const divToSpend = recommendedQty * buyVwap;
        availDivForPrep = Math.max(0, availDivForPrep - divToSpend);
        const estBonusDiv = divToSpend * (spreadPct / 100);
        const estOutputAmount = (divToSpend + estBonusDiv) * chaosPerDiv;
        const overlapsWithGrid = slotBaseIds.has(lot.baseItemTypeId || lot.id);
        const overlapNote = overlapsWithGrid
          ? "Сначала сделай Шаг 0, потом на оставшиеся Div ставь обычные слоты ниже."
          : "";

        actions.push({
          currency: "Chaos",
          deficitAmount: deficitChaos,
          deficitDiv: deficitChaosDiv,
          conversionItem: lot,
          recommendedQty,
          divToSpend,
          estOutputAmount,
          estBonusDiv,
          spreadPct,
          overlapsWithGrid,
          overlapNote,
          profitText: `Обменяй ~${divToSpend.toFixed(1)} Div через ${lot.name} (Div → Chaos, конс. +${spreadPct.toFixed(1)}%) → получишь ~${Math.round(estOutputAmount)} Chaos (+${estBonusDiv.toFixed(1)} Div сверху).`,
          fastText: `Или прямой обмен ${budgetDiv.toFixed(1)} Div → ${Math.round(budgetDiv * chaosPerDiv)} Chaos на бирже (0% профита, но старт за 1 минуту).`
        });
      } else {
        availDivForPrep = Math.max(0, availDivForPrep - budgetDiv);
        const estChaos = budgetDiv * chaosPerDiv;
        actions.push({
          currency: "Chaos",
          deficitAmount: deficitChaos,
          deficitDiv: deficitChaosDiv,
          conversionItem: null,
          recommendedQty: 0,
          divToSpend: budgetDiv,
          estOutputAmount: estChaos,
          estBonusDiv: 0,
          spreadPct: 0,
          overlapsWithGrid: false,
          overlapNote: "",
          profitText: `Не хватает ~${Math.round(deficitChaos)} Chaos (~${deficitChaosDiv.toFixed(1)} Div) — обменяй ${budgetDiv.toFixed(1)} Div на Chaos напрямую на бирже.`,
          fastText: `Прямой обмен ${budgetDiv.toFixed(1)} Div → ${Math.round(estChaos)} Chaos на бирже (старт за 1 минуту).`
        });
      }
    }
  }

  if (deficitExDiv > DEFICIT_THRESHOLD_DIV) {
    if (availDivForPrep < DEFICIT_THRESHOLD_DIV) {
      actions.push({
        currency: "Ex",
        deficitAmount: deficitEx,
        deficitDiv: deficitExDiv,
        conversionItem: null,
        recommendedQty: 0,
        divToSpend: 0,
        estOutputAmount: 0,
        estBonusDiv: 0,
        spreadPct: 0,
        overlapsWithGrid: false,
        overlapNote: "",
        profitText:
          "На руках нет Div для конвертации Div → Ex: сначала запусти слоты Chaos → Div на свои Хаосы, а когда придут первые Div — подключи Ex-контур (либо докупи Ex напрямую за Chaos).",
        fastText: ""
      });
    } else {
      const budgetDiv = Math.min(deficitExDiv, availDivForPrep);
      const lot = pickBestConversionLot(flips, "div-to-ex");
      const buyVwap = lot ? Number(lot.buyVwap) : 0;
      const maxUnitsByAvail = buyVwap > 0 ? Math.floor(availDivForPrep / buyVwap) : 0;
      const desiredUnits = buyVwap > 0 ? Math.max(1, Math.round(budgetDiv / buyVwap)) : 0;
      const recommendedQty = maxUnitsByAvail >= 1 ? Math.min(desiredUnits, maxUnitsByAvail) : 0;

      if (lot && recommendedQty >= 1) {
        const spreadPct = Math.max(0, Number(lot.conservativeSpreadPct ?? lot.spreadPct) || 0);
        const divToSpend = recommendedQty * buyVwap;
        availDivForPrep = Math.max(0, availDivForPrep - divToSpend);
        const estBonusDiv = divToSpend * (spreadPct / 100);
        const estOutputAmount = (divToSpend + estBonusDiv) * exPerDiv;
        const overlapsWithGrid = slotBaseIds.has(lot.baseItemTypeId || lot.id);
        const overlapNote = overlapsWithGrid
          ? "Сначала сделай Шаг 0, потом на оставшиеся Div ставь обычные слоты ниже."
          : "";

        actions.push({
          currency: "Ex",
          deficitAmount: deficitEx,
          deficitDiv: deficitExDiv,
          conversionItem: lot,
          recommendedQty,
          divToSpend,
          estOutputAmount,
          estBonusDiv,
          spreadPct,
          overlapsWithGrid,
          overlapNote,
          profitText: `Обменяй ~${divToSpend.toFixed(1)} Div через ${lot.name} (Div → Ex, конс. +${spreadPct.toFixed(1)}%) → получишь ~${Math.round(estOutputAmount)} Ex (+${estBonusDiv.toFixed(1)} Div сверху). Учти расход голды на получение Ex.`,
          fastText: `Или прямой обмен ${budgetDiv.toFixed(1)} Div → ${Math.round(budgetDiv * exPerDiv)} Ex на бирже (0% профита, расход голды на получение Ex).`
        });
      } else {
        availDivForPrep = Math.max(0, availDivForPrep - budgetDiv);
        const estEx = budgetDiv * exPerDiv;
        actions.push({
          currency: "Ex",
          deficitAmount: deficitEx,
          deficitDiv: deficitExDiv,
          conversionItem: null,
          recommendedQty: 0,
          divToSpend: budgetDiv,
          estOutputAmount: estEx,
          estBonusDiv: 0,
          spreadPct: 0,
          overlapsWithGrid: false,
          overlapNote: "",
          profitText: `Не хватает ~${Math.round(deficitEx)} Ex (~${deficitExDiv.toFixed(1)} Div) — обменяй ${budgetDiv.toFixed(1)} Div на Ex на бирже с учётом расхода голды на получение Ex.`,
          fastText: `Прямой обмен ${budgetDiv.toFixed(1)} Div → ${Math.round(estEx)} Ex на бирже.`
        });
      }
    }
  }

  if (deficitDiv > DEFICIT_THRESHOLD_DIV) {
    const text =
      haveDiv <= 0
        ? "На руках 0 Div — сначала запусти слоты Chaos → Div на свои Хаосы; первые Div придут через 20–40 минут, после чего открой обратный обмен Div → Chaos."
        : `На руках ${haveDiv.toFixed(1)} Div, а на все слоты нужно ~${needDiv.toFixed(1)} Div (не хватает ~${deficitDiv.toFixed(1)} Div) — сначала запусти слоты Chaos → Div, первые Div придут через 20–40 минут и закроют обратку Div → Chaos.`;
    actions.push({
      currency: "Div",
      deficitAmount: deficitDiv,
      deficitDiv,
      conversionItem: null,
      recommendedQty: 0,
      divToSpend: 0,
      estOutputAmount: deficitDiv,
      estBonusDiv: 0,
      spreadPct: 0,
      overlapsWithGrid: false,
      overlapNote: "",
      profitText: text,
      fastText: ""
    });
  }

  return {
    needChaos,
    needDiv,
    needEx,
    deficitChaos,
    deficitChaosDiv,
    deficitEx,
    deficitExDiv,
    deficitDiv,
    allCovered: actions.length === 0,
    actions
  };
}

function evaluateSlotForItem(item, slotBudgetDiv, rates, goldCosts) {
  const narrowUph = narrowUnitsPerHour(item);
  const buyPerDiv = currencyPerDiv(item.buyCurrency, rates) || 1;
  const buyVwap = Number(item.buyVwap) || 0;
  const sellVwap = Number(item.sellVwap) || 0;
  const consSpread = Math.max(0, Number(item.conservativeSpreadPct ?? item.spreadPct) || 0);

  if (buyVwap <= 0 || slotBudgetDiv <= 0) return null;

  const budgetInBuy = slotBudgetDiv * buyPerDiv;
  const maxByBudget = Math.floor(budgetInBuy / buyVwap);
  if (!Number.isFinite(maxByBudget) || maxByBudget < 1) return null;

  const targetByTurnover = narrowUph > 0 ? Math.max(1, Math.round(narrowUph * 0.06)) : 1;
  const recommendedQty = Math.min(targetByTurnover, maxByBudget);

  const spendBuyCur = recommendedQty * buyVwap;
  const spendDiv = buyPerDiv > 0 ? spendBuyCur / buyPerDiv : 0;
  const revenueSellCur = recommendedQty * sellVwap;

  const estProfitDivPerRound = spendDiv * (consSpread / 100);
  // Realistic turnover speed: batch of 6% hourly market clears ~1.5-2x/hour, capped at 2.0
  const shareRatio = narrowUph > 0 ? recommendedQty / narrowUph : 0.25;
  const roundsPerHour = shareRatio > 0 ? Math.min(2.0, Math.max(0.4, 0.12 / shareRatio)) : 1.0;
  const estDivPerHour = estProfitDivPerRound * roundsPerHour;

  const goldInfo = estimateRoundGoldCost({
    units: recommendedQty,
    spendAmount: spendBuyCur,
    buyCurrency: item.buyCurrency,
    revenueAmount: revenueSellCur,
    sellCurrency: item.sellCurrency,
    goldCosts
  });
  const goldPerDiv = estProfitDivPerRound > 0 ? goldInfo.totalGold / estProfitDivPerRound : Infinity;

  return {
    item,
    narrowUnitsPerHour: narrowUph,
    narrowDivPerHour: Number(item.minLegDivEquiv) || 0,
    recommendedQty,
    spendBuyCur,
    spendDiv,
    consSpreadPct: consSpread,
    estProfitDivPerRound,
    estDivPerHour,
    goldPerRound: goldInfo.totalGold,
    goldPerDiv
  };
}

function goldEfficiencyScore(slot) {
  if (!slot || !Number.isFinite(slot.goldPerDiv) || slot.goldPerDiv <= 0) return -Infinity;
  // Rewards higher Div/h while penalizing gold-heavy low-value spam
  return slot.estDivPerHour / Math.sqrt(Math.max(10_000, slot.goldPerDiv));
}

function summarizeContour(items, budgetPerSlotDiv, rates, goldCosts) {
  const valid = items.filter((it) => narrowUnitsPerHour(it) > 0 && (Number(it.conservativeSpreadPct) || 0) > 0);
  if (valid.length === 0) {
    return { topDivPerHour: 0, avgSlotDivPerHour: 0, avgSpreadPct: 0, avgGoldPerDiv: Infinity, count: 0 };
  }
  const evaluated = valid
    .map((it) => evaluateSlotForItem(it, budgetPerSlotDiv, rates, goldCosts))
    .filter(Boolean);
  if (evaluated.length === 0) {
    return { topDivPerHour: 0, avgSlotDivPerHour: 0, avgSpreadPct: 0, avgGoldPerDiv: Infinity, count: 0 };
  }
  evaluated.sort((a, b) => goldEfficiencyScore(b) - goldEfficiencyScore(a));
  const top = evaluated.slice(0, 3);
  const topDivPerHour = top.reduce((acc, s) => acc + s.estDivPerHour, 0);
  const avgSlotDivPerHour = topDivPerHour / top.length;
  const avgSpreadPct = top.reduce((acc, s) => acc + s.consSpreadPct, 0) / top.length;
  const finiteGold = top.filter((s) => Number.isFinite(s.goldPerDiv));
  const avgGoldPerDiv = finiteGold.length > 0
    ? finiteGold.reduce((acc, s) => acc + s.goldPerDiv, 0) / finiteGold.length
    : Infinity;

  return {
    topDivPerHour,
    avgSlotDivPerHour,
    avgSpreadPct,
    avgGoldPerDiv,
    count: evaluated.length
  };
}

/**
 * Build bankroll-tailored trading strategy: Chaos vs Ex comparison + 5-7 recommended slots.
 */
export function buildBankStrategy({
  flips = [],
  rates = { exPerDiv: 335, chaosPerDiv: 18.8, exPerChaos: 18.4 },
  bank = { chaos: 1500, div: 70, ex: 0, goldMln: 6.5, targetDiv: 288 },
  goldCosts = DEFAULT_GOLD_COSTS,
  strategy = "balance",
  todayEarnedDiv = 0
} = {}) {
  const safeFlips = Array.isArray(flips) ? flips : [];
  const summary = computeBankSummary(bank, rates, todayEarnedDiv);
  const totalBankDiv = Math.max(0, summary.baseDiv);
  const targetSlotsCount = strategy === "save-gold" ? 6 : 7;
  const perSlotCapDiv = totalBankDiv > 0 ? totalBankDiv / targetSlotsCount : 0;

  const byRoute = (route) =>
    sortFlips(
      safeFlips.filter((f) => f && f.route === route && narrowUnitsPerHour(f) > 0),
      "score"
    );

  // Rank Chaos -> Div and Ex -> Div with gold efficiency so high-margin low-gold items lead
  const rankGoldEfficient = (list) => {
    const evalMap = new Map();
    for (const item of list) {
      const ev = evaluateSlotForItem(item, Math.max(1, perSlotCapDiv), rates, goldCosts);
      evalMap.set(item.id, ev);
    }
    return list.slice().sort((a, b) => {
      const aEv = evalMap.get(a.id);
      const bEv = evalMap.get(b.id);
      if (strategy === "max-div") {
        return (bEv?.estDivPerHour || 0) - (aEv?.estDivPerHour || 0);
      }
      return goldEfficiencyScore(bEv) - goldEfficiencyScore(aEv);
    });
  };

  const chaosToDiv = rankGoldEfficient(byRoute("chaos-to-div"));
  const divToChaos = byRoute("div-to-chaos");
  const divToEx = byRoute("div-to-ex");
  const exToDiv = rankGoldEfficient(byRoute("ex-to-div"));

  // Prefer iconic Div -> Chaos return legs if present
  const preferredReturnNames = ["an audience with the king", "liquid verisium"];
  const sortedDivToChaos = divToChaos.slice().sort((a, b) => {
    const aPref = preferredReturnNames.includes(String(a.name || "").toLowerCase()) ? 1 : 0;
    const bPref = preferredReturnNames.includes(String(b.name || "").toLowerCase()) ? 1 : 0;
    if (bPref !== aPref) return bPref - aPref;
    return (Number(b.score) || 0) - (Number(a.score) || 0);
  });

  const chaosPoolCap = summary.chaosInDiv > 0 ? Math.min(summary.chaosInDiv, totalBankDiv * 0.65) : totalBankDiv * 0.5;
  const slotBudgetChaos = Math.min(perSlotCapDiv * 1.25, chaosPoolCap / 2);
  const slotBudgetDiv = perSlotCapDiv * 1.25;

  let remainingBankDiv = totalBankDiv;
  const picked = [];
  const usedBaseIds = new Set();

  const pushUnique = (list, count, maxSlotBudgetDiv, roleLabel) => {
    let added = 0;
    for (const item of list) {
      if (added >= count || remainingBankDiv <= 0) break;
      if (!item) continue;
      const baseKey = item.baseItemTypeId || item.id;
      if (usedBaseIds.has(baseKey)) continue;

      const allowedBudget = Math.min(maxSlotBudgetDiv, remainingBankDiv);
      const slot = evaluateSlotForItem(item, allowedBudget, rates, goldCosts);
      if (!slot || slot.spendDiv > remainingBankDiv + 1e-9) continue;

      usedBaseIds.add(baseKey);
      remainingBankDiv = Math.max(0, remainingBankDiv - slot.spendDiv);
      picked.push({
        ...slot,
        roleLabel
      });
      added++;
    }
  };

  if (strategy === "save-gold") {
    pushUnique(chaosToDiv, 4, slotBudgetChaos, "Основа Chaos → Div");
    pushUnique(sortedDivToChaos, 2, slotBudgetDiv, "Обратный обмен Div → Chaos");
  } else if (strategy === "max-div") {
    pushUnique(chaosToDiv, 2, slotBudgetChaos, "Основа Chaos → Div");
    pushUnique(sortedDivToChaos, 1, slotBudgetDiv, "Обратный обмен Div → Chaos");
    pushUnique(divToEx, 1, slotBudgetDiv, "Пополнение Ex (Div → Ex)");
    pushUnique(exToDiv, 3, slotBudgetDiv, "Доп. обмен Ex → Div");
  } else {
    // balance
    pushUnique(chaosToDiv, 3, slotBudgetChaos, "Основа Chaos → Div");
    pushUnique(sortedDivToChaos, 1, slotBudgetDiv, "Обратный обмен Div → Chaos");
    pushUnique(divToEx, 1, slotBudgetDiv, "Пополнение Ex (Div → Ex)");
    pushUnique(exToDiv, 2, slotBudgetDiv, "Экономный Ex → Div");
  }

  // Contour comparison (evaluated on comparable per-slot budget)
  const compareBudgetDiv = Math.max(2, totalBankDiv / 5);
  const chaosContour = summarizeContour(chaosToDiv, compareBudgetDiv, rates, goldCosts);
  const exContour = summarizeContour(exToDiv, compareBudgetDiv, rates, goldCosts);

  const exGoldRate = Number(goldCosts?.Ex ?? DEFAULT_GOLD_COSTS.Ex);
  const chaosGoldK = Number.isFinite(chaosContour.avgGoldPerDiv) ? Math.round(chaosContour.avgGoldPerDiv / 1000) : null;
  const exGoldK = Number.isFinite(exContour.avgGoldPerDiv) ? Math.round(exContour.avgGoldPerDiv / 1000) : null;

  let verdict;
  if (exContour.count === 0) {
    verdict = {
      winner: "chaos",
      headline: "Работаем через Chaos ↔ Div",
      detail: "В текущем снимке нет ликвидных Ex → Div связок — держи весь оборот в паре Chaos ↔ Div."
    };
  } else {
    const limitPerDiv = summary.goldLimitPerDiv;
    const exBetterYield =
      exContour.avgSlotDivPerHour >= chaosContour.avgSlotDivPerHour ||
      exContour.avgSpreadPct >= chaosContour.avgSpreadPct * 1.3;
    const exGoldCompetitive =
      Number.isFinite(exContour.avgGoldPerDiv) &&
      (!Number.isFinite(chaosContour.avgGoldPerDiv) ||
        exContour.avgGoldPerDiv <= chaosContour.avgGoldPerDiv * 1.15 ||
        exContour.avgGoldPerDiv <= limitPerDiv);
    const exMuchMoreGoldHeavy =
      !Number.isFinite(exContour.avgGoldPerDiv) ||
      (Number.isFinite(chaosContour.avgGoldPerDiv) &&
        exContour.avgGoldPerDiv > chaosContour.avgGoldPerDiv * 1.35 &&
        exContour.avgGoldPerDiv > limitPerDiv);

    if (exGoldCompetitive && exBetterYield) {
      verdict = {
        winner: "ex",
        headline: `При ставке ${exGoldRate} голды/Ex выгоднее делать упор на Ex`,
        detail: `Обмен через Ex даёт ~+${exContour.topDivPerHour.toFixed(1)} Div/ч (~${exGoldK ?? "—"}k голды/+1 Div) против Chaos ~+${chaosContour.topDivPerHour.toFixed(1)} Div/ч (~${chaosGoldK ?? "—"}k голды/+1 Div).`
      };
    } else if (exMuchMoreGoldHeavy) {
      verdict = {
        winner: "chaos",
        headline: `При ставке ${exGoldRate} голды/Ex выгоднее основа на Chaos и лимит голды на Ex`,
        detail: `Обмен через Ex тратит ~${exGoldK ?? "—"}k голды/+1 Div против Chaos ~${chaosGoldK ?? "—"}k/+1 Div. Держи основу в Chaos ↔ Div.`
      };
    } else {
      verdict = {
        winner: "hybrid",
        headline: `При ставке ${exGoldRate} голды/Ex лучше совместить Chaos и экономный Ex`,
        detail: `Chaos (~${chaosGoldK ?? "—"}k голды/+1 Div) и Ex (~${exGoldK ?? "—"}k голды/+1 Div) сопоставимы — используй обе пары.`
      };
    }
  }

  const currencyPrep = computeCurrencyPrep(bank, picked, safeFlips, rates);

  return {
    summary,
    comparison: {
      chaosContour,
      exContour,
      verdict
    },
    slots: picked,
    currencyPrep
  };
}

/**
 * Proper Russian declension for "сделка / сделки / сделок".
 */
export function pluralizeDeals(count) {
  const n = Math.abs(Math.floor(Number(count) || 0));
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${n} сделок`;
  if (mod10 === 1) return `${n} сделка`;
  if (mod10 >= 2 && mod10 <= 4) return `${n} сделки`;
  return `${n} сделок`;
}

/**
 * Count active (non-closed) orders.
 */
export function countActiveOrders(orders) {
  if (!Array.isArray(orders)) return 0;
  return orders.filter((o) => o && o.status !== "closed").length;
}

/**
 * Add order enforcing hard MAX_SLOTS=10 limit on active orders.
 */
export function addOrderToState(orders, newOrder, maxSlots = MAX_SLOTS) {
  const list = Array.isArray(orders) ? orders.slice() : [];
  if (countActiveOrders(list) >= maxSlots) {
    return {
      ok: false,
      orders: list,
      error: `Достигнут лимит биржи: максимум ${maxSlots} активных слотов.`
    };
  }
  return {
    ok: true,
    orders: [newOrder, ...list],
    error: null
  };
}

/**
 * Reopen a closed order enforcing hard MAX_SLOTS=10 limit on active orders.
 * When dailyLog is passed, rolls back previously recorded actualProfitDiv and deal count
 * for ord.closedDate so re-closing the order never double-counts daily earnings.
 */
export function reopenOrderInState(orders, orderId, maxSlots = MAX_SLOTS, dailyLog = null) {
  const list = Array.isArray(orders) ? orders.slice() : [];
  const log = dailyLog && typeof dailyLog === "object" ? { ...dailyLog } : null;
  const idx = list.findIndex((o) => o && o.id === orderId);
  if (idx === -1) return { ok: false, orders: list, dailyLog: log, error: "Ордер не найден." };
  if (list[idx].status !== "closed") return { ok: true, orders: list, dailyLog: log, error: null };

  if (countActiveOrders(list) >= maxSlots) {
    return {
      ok: false,
      orders: list,
      dailyLog: log,
      error: `Нельзя переоткрыть: уже занято ${maxSlots}/${maxSlots} активных слотов.`
    };
  }

  const prevOrder = list[idx];
  if (log && prevOrder.closedDate && log[prevOrder.closedDate]) {
    const prevDay = log[prevOrder.closedDate];
    const rollbackProfit = Number.isFinite(Number(prevOrder.actualProfitDiv))
      ? Number(prevOrder.actualProfitDiv)
      : 0;
    const nextCount = Math.max(0, (Number(prevDay.count) || 0) - 1);
    const nextProfit = nextCount === 0
      ? 0
      : Number(((Number(prevDay.profitDiv) || 0) - rollbackProfit).toFixed(4));
    log[prevOrder.closedDate] = {
      profitDiv: nextProfit,
      count: nextCount
    };
  }

  list[idx] = { ...prevOrder, status: "selling", actualProfitDiv: undefined, closedDate: undefined };
  return { ok: true, orders: list, dailyLog: log, error: null };
}

/**
 * Close an order and record actual realized profit in dailyLog[dateKey].
 */
export function closeOrderInState(orders, dailyLog, orderId, actualProfitDiv, dateKey) {
  const list = Array.isArray(orders) ? orders.slice() : [];
  const log = dailyLog && typeof dailyLog === "object" ? { ...dailyLog } : {};
  const idx = list.findIndex((o) => o && o.id === orderId);
  if (idx === -1) return { orders: list, dailyLog: log };

  const profit = Number.isFinite(Number(actualProfitDiv)) ? Number(actualProfitDiv) : 0;
  const wasClosed = list[idx].status === "closed";
  list[idx] = { ...list[idx], status: "closed", actualProfitDiv: profit, closedDate: dateKey };

  if (!wasClosed && dateKey) {
    const prev = log[dateKey] || { profitDiv: 0, count: 0 };
    log[dateKey] = {
      profitDiv: Number((prev.profitDiv + profit).toFixed(4)),
      count: prev.count + 1
    };
  }

  return { orders: list, dailyLog: log };
}

/**
 * Remove only closed orders from the list without touching daily earnings log.
 */
export function clearClosedOrders(orders) {
  if (!Array.isArray(orders)) return [];
  return orders.filter((o) => o && o.status !== "closed");
}

/**
 * Format ISO UTC timestamp as exact closed-hour date & time label, e.g. "01.01.2027 · 15:00 UTC".
 */
export function formatUtcHour(hourIsoUtc) {
  if (!hourIsoUtc || typeof hourIsoUtc !== "string") return "";
  const ts = Date.parse(hourIsoUtc);
  if (!Number.isFinite(ts)) return "";
  const d = new Date(ts);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = String(d.getUTCFullYear());
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${dd}.${mo}.${yyyy} · ${hh}:${mm} UTC`;
}

/**
 * Shift a dense Competing wall rate into either "front" (1 step ahead of competitors)
 * or "in-wall" (exact wall rate, wait in queue).
 */
export function computeWallPlacement(
  wallRate,
  format = "item-per-cur",
  side = "buy",
  mode = "front",
  stepPct = 1.5
) {
  const r = Number(wallRate);
  if (!Number.isFinite(r) || r <= 0) return 0;
  if (mode !== "front") return r;

  const s = Number(stepPct);
  const factor = 1 + (Number.isFinite(s) && s > 0 ? s : 1.5) / 100;

  if (side === "buy") {
    // Better for counterparty (seller): pay more currency per item, or ask fewer items per 1 currency
    return format === "cur-per-item" ? r / factor : r * factor;
  }
  // side === "sell": better for counterparty (buyer): offer more items per 1 currency, or ask less currency per item
  return format === "cur-per-item" ? r * factor : r / factor;
}

/**
 * Calculate live Alt order-book trade plan using strict integer exchange pairs
 * (buyOrder.spendInt and sellOrder.receiveInt) with guaranteed wall bypass in "front" mode.
 * All profit/ROI/KPI numbers are strictly computed from real integer exchange amounts.
 */
export function calculateAltTradePlan({
  units,
  buyWallRate,
  buyFmt = "item-per-cur",
  sellWallRate,
  sellFmt = "cur-per-item",
  buyCurrency,
  sellCurrency,
  mode = "front",
  stepPct = 1.5,
  rates
} = {}) {
  const invalid = {
    valid: false,
    mode,
    units: 0,
    buyCurrency: buyCurrency || "",
    sellCurrency: sellCurrency || "",
    buyOrder: null,
    sellOrder: null,
    spendExact: 0,
    spendDiv: 0,
    revenueExact: 0,
    revenueDiv: 0,
    profitInBuy: 0,
    profitDiv: 0,
    roiPct: 0,
    trafficLight: getRoiTrafficLight(NaN),
    spendAmount: 0,
    revenueAmount: 0,
    profitInBuyCurrency: 0,
    profitInDiv: 0
  };

  const u = Math.floor(Number(units));
  const bWall = Number(buyWallRate);
  const sWall = Number(sellWallRate);
  if (!Number.isFinite(u) || u < 1) return invalid;
  if (!Number.isFinite(bWall) || bWall <= 0) return invalid;
  if (!Number.isFinite(sWall) || sWall <= 0) return invalid;

  const buyPerDiv = currencyPerDiv(buyCurrency, rates);
  const sellPerDiv = currencyPerDiv(sellCurrency, rates);
  if (!Number.isFinite(buyPerDiv) || !Number.isFinite(sellPerDiv)) return invalid;

  const buyWallPricePerUnit = buyFmt === "cur-per-item" ? 1 / bWall : bWall;
  const sellWallPricePerUnit = sellFmt === "cur-per-item" ? 1 / sWall : sWall;

  const buyTargetRate = computeWallPlacement(bWall, buyFmt, "buy", mode, stepPct);
  const sellTargetRate = computeWallPlacement(sWall, sellFmt, "sell", mode, stepPct);

  const buyTargetPricePerUnit = buyFmt === "cur-per-item" ? 1 / buyTargetRate : buyTargetRate;
  const sellTargetPricePerUnit = sellFmt === "cur-per-item" ? 1 / sellTargetRate : sellTargetRate;

  // Step 1: Buy integer order (I WANT u items, I HAVE spendInt buyCurrency)
  let spendInt = Math.max(1, Math.round(u * buyTargetPricePerUnit));
  if (mode === "front" && spendInt / u <= buyWallPricePerUnit + 1e-12) {
    spendInt = Math.max(1, Math.floor(u * buyWallPricePerUnit + 1e-9) + 1);
  }

  // Step 2: Sell integer order (I WANT receiveInt sellCurrency, I HAVE sellUnits items)
  const sellUnits = u;
  let receiveInt = Math.max(1, Math.round(sellUnits * sellTargetPricePerUnit));
  if (mode === "front" && receiveInt / sellUnits >= sellWallPricePerUnit - 1e-12) {
    const strictlyBelow = Math.ceil(sellUnits * sellWallPricePerUnit - 1e-9) - 1;
    if (strictlyBelow >= 1) {
      receiveInt = strictlyBelow;
    } else {
      receiveInt = 1;
    }
  }

  const buyEffPrice = spendInt / u;
  const sellEffPrice = receiveInt / sellUnits;

  const spendDiv = spendInt / buyPerDiv;
  const revenueDiv = receiveInt / sellPerDiv;
  const profitDiv = revenueDiv - spendDiv;
  const profitInBuy = buyCurrency === sellCurrency ? receiveInt - spendInt : profitDiv * buyPerDiv;
  const roiPct = spendDiv > 0 ? (profitDiv / spendDiv) * 100 : 0;

  return {
    valid: true,
    mode,
    units: u,
    buyCurrency,
    sellCurrency,
    buyOrder: {
      want: u,
      have: spendInt,
      units: u,
      spendInt,
      effectivePricePerUnit: buyEffPrice,
      effectiveRate: buyFmt === "cur-per-item" ? u / spendInt : buyEffPrice,
      strictlyFront: buyEffPrice > buyWallPricePerUnit + 1e-12
    },
    sellOrder: {
      want: receiveInt,
      have: sellUnits,
      units: sellUnits,
      receiveInt,
      effectivePricePerUnit: sellEffPrice,
      effectiveRate: sellFmt === "cur-per-item" ? sellUnits / receiveInt : sellEffPrice,
      strictlyFront: sellEffPrice < sellWallPricePerUnit - 1e-12
    },
    spendExact: spendInt,
    spendDiv,
    revenueExact: receiveInt,
    revenueDiv,
    profitInBuy,
    profitDiv,
    roiPct,
    trafficLight: getRoiTrafficLight(roiPct),
    spendAmount: spendInt,
    revenueAmount: receiveInt,
    profitInBuyCurrency: profitInBuy,
    profitInDiv: profitDiv
  };
}

/**
 * Compare "front" (ahead of competing wall) vs "in-wall" (wait in queue) strategies
 * side-by-side and return an actionable verdict.
 */
export function compareWallStrategies(params = {}) {
  const front = calculateAltTradePlan({ ...params, mode: "front" });
  const inWall = calculateAltTradePlan({ ...params, mode: "in-wall" });

  if (!front.valid || !inWall.valid) {
    return {
      valid: false,
      front,
      inWall,
      decision: {
        tone: "bad",
        text: "Введите корректные цены стенок и количество."
      }
    };
  }

  let decision;
  if (front.roiPct >= 8) {
    decision = {
      tone: "good",
      text: "Ставь перед стенкой — хороший запас, ордер уйдёт первым"
    };
  } else if (front.roiPct >= 4) {
    decision = {
      tone: "warn",
      text: "Перед стенкой умеренный плюс — можно брать для быстрого оборота, либо сравнить со стенкой"
    };
  } else if (inWall.roiPct >= 8) {
    decision = {
      tone: "wall",
      text: "Перед стенкой мало запаса (<4%) — либо ставь в стенку и жди очередь, либо бери соседний лот"
    };
  } else {
    decision = {
      tone: "bad",
      text: "Спреда почти нет (<4% даже в стенке) — лучше пропустить этот лот"
    };
  }

  return {
    valid: true,
    front,
    inWall,
    decision
  };
}

/**
 * Calculate actual realized profit in Div from the gross sale revenue entered by the player
 * in the order's exit currency (Div, Chaos, or Ex).
 */
export function computeActualProfitFromRevenue(order, actualRevenueAmount, rates) {
  const isBlank =
    actualRevenueAmount === null ||
    actualRevenueAmount === undefined ||
    (typeof actualRevenueAmount === "string" && actualRevenueAmount.trim() === "");
  const rev = isBlank ? NaN : Number(actualRevenueAmount);
  if (!order || !Number.isFinite(rev) || rev <= 0) {
    return {
      valid: false,
      revenueAmount: 0,
      sellCurrency: order?.sellCurrency || "Div",
      revenueDiv: 0,
      costInDiv: 0,
      profitDiv: 0
    };
  }

  const sellCurrency = order.sellCurrency || "Div";
  const sellPerDiv = currencyPerDiv(sellCurrency, rates);
  if (!Number.isFinite(sellPerDiv) || sellPerDiv <= 0) {
    return {
      valid: false,
      revenueAmount: rev,
      sellCurrency,
      revenueDiv: 0,
      costInDiv: 0,
      profitDiv: 0
    };
  }

  const revenueDiv = rev / sellPerDiv;
  let costInDiv = Number(order.costInDiv);
  if (!Number.isFinite(costInDiv) || costInDiv < 0) {
    const spend = Number(order.spendAmount);
    const buyPerDiv = currencyPerDiv(order.buyCurrency || "Div", rates);
    costInDiv = Number.isFinite(spend) && Number.isFinite(buyPerDiv) && buyPerDiv > 0
      ? spend / buyPerDiv
      : 0;
  }

  return {
    valid: true,
    revenueAmount: rev,
    sellCurrency,
    revenueDiv,
    costInDiv,
    profitDiv: revenueDiv - costInDiv
  };
}

function parseFiniteNumeric(val) {
  if (val === null || val === undefined || typeof val === "boolean") return NaN;
  if (typeof val === "number") return Number.isFinite(val) ? val : NaN;
  if (typeof val === "string") {
    const cleaned = val.trim().replace(/\s+/g, "").replace(",", ".");
    if (!cleaned) return NaN;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

/**
 * Sanitize persisted bankroll object from localStorage without turning explicit 0 into defaults.
 */
export function normalizePersistedBank(raw, defaults = {}) {
  const base = {
    chaos: Number.isFinite(Number(defaults?.chaos)) ? Number(defaults.chaos) : 1500,
    div: Number.isFinite(Number(defaults?.div)) ? Number(defaults.div) : 70,
    ex: Number.isFinite(Number(defaults?.ex)) ? Number(defaults.ex) : 0,
    goldMln: Number.isFinite(Number(defaults?.goldMln)) ? Number(defaults.goldMln) : 6.5,
    targetDiv: Number.isFinite(Number(defaults?.targetDiv)) && Number(defaults.targetDiv) >= 1
      ? Number(defaults.targetDiv)
      : 288
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...base };
  }

  const pickNonNeg = (key) => {
    const n = parseFiniteNumeric(raw[key]);
    return Number.isFinite(n) && n >= 0 ? n : base[key];
  };
  const targetVal = parseFiniteNumeric(raw.targetDiv);

  return {
    chaos: pickNonNeg("chaos"),
    div: pickNonNeg("div"),
    ex: pickNonNeg("ex"),
    goldMln: pickNonNeg("goldMln"),
    targetDiv: Number.isFinite(targetVal) && targetVal >= 1 ? targetVal : base.targetDiv
  };
}

function formatRuDecimal(val, maxFrac = 1) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  const fixed = maxFrac > 0 ? n.toFixed(maxFrac).replace(/\.?0+$/, "") : String(Math.round(n));
  return fixed.replace(".", ",");
}

/**
 * Convert hourly item turnover into per-minute speed and readable Russian label.
 */
export function computeTurnoverPerMinute(unitsPerHour) {
  const uph = Number(unitsPerHour);
  if (!Number.isFinite(uph) || uph <= 0) {
    return { unitsPerMin: 0, minsPerUnit: 0, label: "—" };
  }

  const unitsPerMin = uph / 60;
  const minsPerUnit = 60 / uph;

  let label;
  if (unitsPerMin >= 50) {
    label = `~${Math.round(unitsPerMin).toLocaleString("ru-RU")} шт/мин`;
  } else if (unitsPerMin >= 1) {
    label = `~${formatRuDecimal(unitsPerMin, 1)} шт/мин`;
  } else {
    const upmStr = formatRuDecimal(unitsPerMin, unitsPerMin < 0.1 ? 2 : 1);
    const mpuStr = formatRuDecimal(minsPerUnit, minsPerUnit >= 10 ? 0 : 1);
    label = `~${upmStr} шт/мин (1 шт / ~${mpuStr} мин)`;
  }

  return { unitsPerMin, minsPerUnit, label };
}

/**
 * Estimate fill time window at calm market share (default 8-15%) and compute
 * 3 integer quantity presets for 15 min, 30 min, and 1 h (at ~10% flow, capped at <=25% hourly turnover).
 */
export function estimateOrderFillWindow(qty, unitsPerHour, shareRange = [0.08, 0.15]) {
  const uph = Number(unitsPerHour);
  if (!Number.isFinite(uph) || uph <= 0) {
    return { valid: false, minMinutes: 0, maxMinutes: 0, windowLabel: "", presets: [] };
  }

  const rawLow = Array.isArray(shareRange) ? Number(shareRange[0]) : 0.08;
  const rawHigh = Array.isArray(shareRange) ? Number(shareRange[1]) : 0.15;
  const lowShare = Number.isFinite(rawLow) && rawLow > 0 ? Math.min(rawLow, rawHigh || rawLow) : 0.08;
  const highShare = Number.isFinite(rawHigh) && rawHigh > 0 ? Math.max(rawLow || rawHigh, rawHigh) : 0.15;

  const upm = uph / 60;
  const q = Math.max(0, Math.floor(Number(qty) || 0));
  const minMinutes = q > 0 ? q / (upm * highShare) : 0;
  const maxMinutes = q > 0 ? q / (upm * lowShare) : 0;

  let windowLabel = "";
  if (q > 0) {
    if (maxMinutes < 1) {
      windowLabel = "≈ <1 мин при 10% очереди";
    } else if (maxMinutes < 90) {
      const lo = Math.max(1, Math.round(minMinutes));
      const hi = Math.max(lo, Math.round(maxMinutes));
      windowLabel = lo === hi
        ? `≈ ${lo} мин при 10% очереди`
        : `≈ ${lo}–${hi} мин при 10% очереди`;
    } else {
      const loH = formatRuDecimal(minMinutes / 60, 1);
      const hiH = formatRuDecimal(maxMinutes / 60, 1);
      windowLabel = loH === hiH
        ? `≈ ${loH} ч при 10% очереди`
        : `≈ ${loH}–${hiH} ч при 10% очереди`;
    }
  }

  const maxSafe = Math.max(1, Math.floor(uph * 0.25));
  const windows = [
    { minutes: 15, label: "~15 мин" },
    { minutes: 30, label: "~30 мин" },
    { minutes: 60, label: "~1 ч" }
  ];
  const presets = windows.map((w) => {
    const rawQty = Math.round(upm * w.minutes * 0.10);
    const presetQty = Math.min(maxSafe, Math.max(1, rawQty));
    return {
      minutes: w.minutes,
      label: w.label,
      qty: presetQty
    };
  });

  return {
    valid: true,
    minMinutes,
    maxMinutes,
    windowLabel,
    presets
  };
}

function rateToPricePerUnit(rate, format) {
  const r = Number(rate);
  if (!Number.isFinite(r) || r <= 0) return NaN;
  return format === "cur-per-item" ? 1 / r : r;
}

/**
 * Resolve exact PoE 2 Currency Exchange Alt Ratio format for a given pricePerUnit and side:
 * - Buy ("buy"): I WANT Item | I HAVE Currency -> 0 < p < 1 flips to "cur-per-item" (X : 1), else "item-per-cur" (1 : X).
 * - Sell ("sell"): I WANT Currency | I HAVE Item -> p >= 1 flips to "item-per-cur" (X : 1), else "cur-per-item" (1 : X).
 */
export function resolveGameRatioFormat(pricePerUnit, side = "buy") {
  const p = Number(pricePerUnit);
  if (side === "sell") {
    return Number.isFinite(p) && p >= 1 ? "item-per-cur" : "cur-per-item";
  }
  return Number.isFinite(p) && p > 0 && p < 1 ? "cur-per-item" : "item-per-cur";
}

/**
 * Format a live mirror string matching the exact PoE 2 Alt Ratio column orientation.
 */
export function formatGameAltMirror(rateVal, format, side, currencyLabel) {
  const r = formatRateInput(rateVal);
  if (!r) return "";
  const cur = String(currencyLabel || "").trim() || "вал";

  if (side === "sell") {
    if (format === "item-per-cur") {
      return `${r} : 1 (${r} ${cur} за 1 шт)`;
    }
    return `1 : ${r} (1 ${cur} за ${r} шт)`;
  }

  if (format === "cur-per-item") {
    return `${r} : 1 (${r} шт за 1 ${cur})`;
  }
  return `1 : ${r} (1 шт за ${r} ${cur})`;
}

/**
 * Detect when the user likely typed an Alt Ratio value (> 1.05) into the inverted format
 * by comparing deviation from VWAP in current vs opposite format.
 */
export function detectInvertedRatioHint(inputRate, currentFormat, vwapPricePerUnit, side, currencyLabel) {
  const r = Number(inputRate);
  const vwap = Number(vwapPricePerUnit);
  if (!Number.isFinite(r) || r <= 1.05 || !Number.isFinite(vwap) || vwap <= 0) {
    return { inverted: false };
  }

  const otherFormat = currentFormat === "item-per-cur" ? "cur-per-item" : "item-per-cur";
  const pCurrent = rateToPricePerUnit(r, currentFormat);
  const pOther = rateToPricePerUnit(r, otherFormat);
  if (!Number.isFinite(pCurrent) || pCurrent <= 0 || !Number.isFinite(pOther) || pOther <= 0) {
    return { inverted: false };
  }

  const devCurrent = Math.max(pCurrent / vwap, vwap / pCurrent);
  const devOther = Math.max(pOther / vwap, vwap / pOther);

  if (devCurrent >= 2.5 && devOther <= 1.8 && devCurrent >= devOther * 2) {
    return {
      inverted: true,
      suggestedFormat: otherFormat,
      suggestedMirror: formatGameAltMirror(r, otherFormat, side, currencyLabel),
      currentPricePerUnit: pCurrent,
      suggestedPricePerUnit: pOther
    };
  }

  return { inverted: false };
}

/**
 * Compute per-leg hourly & per-minute item turnovers, currency volumes, and bottleneck leg.
 */
export function computeLegTurnovers(item) {
  const empty = {
    buyUnitsPerHour: 0,
    buyUnitsPerMin: 0,
    buyCurrencyVol: 0,
    buyCurrency: "",
    sellUnitsPerHour: 0,
    sellUnitsPerMin: 0,
    sellCurrencyVol: 0,
    sellCurrency: "",
    bottleneckLeg: null
  };
  if (!item || typeof item !== "object") return empty;

  let buyUnitsPerHour = 0;
  let buyCurrencyVol = 0;
  let buyCurrency = "";
  let sellUnitsPerHour = 0;
  let sellCurrencyVol = 0;
  let sellCurrency = "";

  if (Number.isFinite(item.buyVolPerHour) && Number.isFinite(item.sellVolPerHour)) {
    const buyVol = Number(item.buyVolPerHour);
    const buyPrice = Number(item.buyVwap);
    const sellVol = Number(item.sellVolPerHour);
    const sellPrice = Number(item.sellVwap);

    buyCurrencyVol = buyVol > 0 ? buyVol : 0;
    buyCurrency = String(item.buyCurrency || "");
    buyUnitsPerHour = buyVol > 0 && buyPrice > 0 ? buyVol / buyPrice : 0;

    sellCurrencyVol = sellVol > 0 ? sellVol : 0;
    sellCurrency = String(item.sellCurrency || "");
    sellUnitsPerHour = sellVol > 0 && sellPrice > 0 ? sellVol / sellPrice : 0;
  } else {
    const exVol = Number(item.exVolPerHour);
    const exPrice = Number(item.exVwap);
    const divVol = Number(item.divVolPerHour);
    const divPrice = Number(item.divVwap);

    buyCurrencyVol = exVol > 0 ? exVol : 0;
    buyCurrency = exVol > 0 ? "Ex" : "";
    buyUnitsPerHour = exVol > 0 && exPrice > 0 ? exVol / exPrice : 0;

    sellCurrencyVol = divVol > 0 ? divVol : 0;
    sellCurrency = divVol > 0 ? "Div" : "";
    sellUnitsPerHour = divVol > 0 && divPrice > 0 ? divVol / divPrice : 0;
  }

  if (!Number.isFinite(buyUnitsPerHour) || buyUnitsPerHour < 0) buyUnitsPerHour = 0;
  if (!Number.isFinite(sellUnitsPerHour) || sellUnitsPerHour < 0) sellUnitsPerHour = 0;

  const buyUnitsPerMin = buyUnitsPerHour > 0 ? buyUnitsPerHour / 60 : 0;
  const sellUnitsPerMin = sellUnitsPerHour > 0 ? sellUnitsPerHour / 60 : 0;
  const bottleneckLeg =
    buyUnitsPerHour > 0 && sellUnitsPerHour > 0
      ? (buyUnitsPerHour <= sellUnitsPerHour ? "buy" : "sell")
      : null;

  return {
    buyUnitsPerHour,
    buyUnitsPerMin,
    buyCurrencyVol,
    buyCurrency,
    sellUnitsPerHour,
    sellUnitsPerMin,
    sellCurrencyVol,
    sellCurrency,
    bottleneckLeg
  };
}
