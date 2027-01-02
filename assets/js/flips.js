import {
  FALLBACK_ICON_URL,
  MAX_SLOTS,
  DEFAULT_GOLD_COSTS,
  currencyIconUrl,
  filterFlips,
  sortFlips,
  filterLiquidPairs,
  formatRelativeAge,
  formatUtcHour,
  safeIconUrl,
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
  buildBankStrategy,
  pluralizeDeals,
  countActiveOrders,
  addOrderToState,
  reopenOrderInState,
  closeOrderInState,
  clearClosedOrders,
  compareWallStrategies,
  computeActualProfitFromRevenue,
  normalizePersistedBank,
  computeTurnoverPerMinute,
  estimateOrderFillWindow,
  resolveGameRatioFormat,
  formatGameAltMirror,
  detectInvertedRatioHint,
  getRuSubtitle,
  humanizeItemName,
  computeLegTurnovers
} from "./flips-engine.js";

const DATA_URL = "./data/gold-flips.json";
const STORAGE_KEY = "poe2_fg_flips_v2";

const DEFAULT_PERSISTED = {
  bank: {
    chaos: 1500,
    div: 70,
    ex: 0,
    goldMln: 6.5,
    targetDiv: 288
  },
  strategy: "balance", // "balance" | "max-div" | "save-gold"
  rateOverrides: {
    chaosPerDiv: null,
    exPerDiv: null
  },
  goldCosts: { ...DEFAULT_GOLD_COSTS },
  orders: [],
  dailyLog: {}
};

function todayDateKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseDecimalField(raw) {
  if (raw === null || raw === undefined) return NaN;
  const cleaned = String(raw).trim().replace(/\s+/g, "").replace(",", ".");
  if (!cleaned) return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function pickNonNegFinite(raw, fallback) {
  const n = parseDecimalField(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function loadPersisted() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_PERSISTED);
    const parsed = JSON.parse(raw);
    const ovChaos = parseDecimalField(parsed?.rateOverrides?.chaosPerDiv);
    const ovEx = parseDecimalField(parsed?.rateOverrides?.exPerDiv);
    return {
      bank: normalizePersistedBank(parsed?.bank, DEFAULT_PERSISTED.bank),
      strategy: ["balance", "max-div", "save-gold"].includes(parsed?.strategy)
        ? parsed.strategy
        : "balance",
      rateOverrides: {
        chaosPerDiv: Number.isFinite(ovChaos) && ovChaos > 0 ? ovChaos : null,
        exPerDiv: Number.isFinite(ovEx) && ovEx > 0 ? ovEx : null
      },
      goldCosts: {
        Ex: pickNonNegFinite(parsed?.goldCosts?.Ex, DEFAULT_GOLD_COSTS.Ex),
        Chaos: pickNonNegFinite(parsed?.goldCosts?.Chaos, DEFAULT_GOLD_COSTS.Chaos),
        Div: pickNonNegFinite(parsed?.goldCosts?.Div, DEFAULT_GOLD_COSTS.Div),
        item: pickNonNegFinite(parsed?.goldCosts?.item, DEFAULT_GOLD_COSTS.item)
      },
      orders: Array.isArray(parsed?.orders) ? parsed.orders : [],
      dailyLog: parsed?.dailyLog && typeof parsed.dailyLog === "object" ? parsed.dailyLog : {}
    };
  } catch {
    return structuredClone(DEFAULT_PERSISTED);
  }
}

function savePersisted() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.persisted));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

const state = {
  data: null,
  persisted: loadPersisted(),
  activeRoute: "ex-to-div",
  category: "all",
  sortBy: "score",
  goldOnly: false,
  highLiquidityOnly: false,
  search: "",
  selectedKey: null,
  closingOrderId: null,
  lastDeletedOrder: null,
  calc: {
    name: "",
    nameRu: "",
    iconUrl: FALLBACK_ICON_URL,
    route: "ex-to-div", // "chaos-to-div" | "div-to-chaos" | "ex-to-div" | "div-to-ex" | "in-pair"
    buyCurrency: "Ex",
    sellCurrency: "Div",
    crossSellCurrency: "Div",
    buyVwap: 3.1,
    sellVwap: 0.014,
    inPairSellHint: 3.5,
    unitsPerDiv: 70,
    narrowUnitsPerHour: 0,
    narrowDivPerHour: 0,
    legTurnovers: null,
    mode: "cross", // "cross" | "inpair"
    wallMode: "front", // "front" | "in-wall"
    sellOverridePair: null, // explicit integer { want, have } when user clicks an alt pair
    buyFmt: "item-per-cur", // "item-per-cur" (1 item : X cur) | "cur-per-item" (1 cur : X item)
    sellFmt: "cur-per-item", // default cur-per-item for -> Div
    lastPlan: null,
    lastComparison: null,
    lastGold: null,
    lastBreakeven: null
  }
};

const els = {};

function $(id) {
  return document.getElementById(id);
}

function getEffectiveRates() {
  const base = state.data?.rates || { exPerDiv: 335, chaosPerDiv: 18.8, exPerChaos: 18.4 };
  const ov = state.persisted.rateOverrides;
  const exPerDiv = Number(ov.exPerDiv) > 0 ? Number(ov.exPerDiv) : Number(base.exPerDiv) || 335;
  const chaosPerDiv = Number(ov.chaosPerDiv) > 0 ? Number(ov.chaosPerDiv) : Number(base.chaosPerDiv) || 18.8;
  const exPerChaos = chaosPerDiv > 0 ? exPerDiv / chaosPerDiv : Number(base.exPerChaos) || 18.4;
  return { ...base, exPerDiv, chaosPerDiv, exPerChaos };
}

function getTodayEarned() {
  const entry = state.persisted.dailyLog[todayDateKey()];
  if (!entry || typeof entry !== "object") return { profitDiv: 0, count: 0 };
  return {
    profitDiv: Number(entry.profitDiv) || 0,
    count: Number(entry.count) || 0
  };
}

function fmtNum(val, maxFrac = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFrac
  });
}

function fmtPrice(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  if (n >= 100) return fmtNum(n, 1);
  if (n >= 1) return fmtNum(n, 2);
  if (n >= 0.01) return fmtNum(n, 4);
  return fmtNum(n, 5);
}

function fmtVol(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  if (n >= 1_000_000) return `${fmtNum(n / 1_000_000, 1)}M`;
  if (n >= 1_000) return `${fmtNum(n / 1_000, 1)}k`;
  return fmtNum(n, 0);
}

function fmtGold(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return "—";
  if (n >= 1_000_000) return `${fmtNum(n / 1_000_000, 2)}M`;
  if (n >= 1_000) return `${fmtNum(n / 1_000, 1)}k`;
  return fmtNum(n, 0);
}

function fmtPct(val, withSign = true) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—%";
  const sign = withSign && n > 0 ? "+" : "";
  return `${sign}${fmtNum(n, 1)}%`;
}

function makeImg(src, alt, cls = "") {
  const img = document.createElement("img");
  img.src = safeIconUrl(src);
  img.alt = alt || "";
  img.loading = "lazy";
  img.decoding = "async";
  if (cls) img.className = cls;
  img.onerror = () => {
    const step = Number(img.dataset.fallbackStep || "0");
    if (step === 0 && !img.src.endsWith("/chaos.png") && !img.src.endsWith("chaos.png")) {
      img.dataset.fallbackStep = "1";
      img.src = "./assets/icons/chaos.png";
      return;
    }
    if (step <= 1 && !img.src.endsWith("/divine.png") && !img.src.endsWith("divine.png")) {
      img.dataset.fallbackStep = "2";
      img.src = FALLBACK_ICON_URL;
      return;
    }
    img.hidden = true;
    const parent = img.parentElement;
    if (parent && !parent.querySelector(".flips-icon-fallback")) {
      const badge = document.createElement("span");
      badge.className = "flips-icon-fallback";
      badge.setAttribute("aria-hidden", "true");
      const letter = String(alt || "?").trim().charAt(0).toUpperCase() || "?";
      badge.textContent = letter;
      parent.appendChild(badge);
    }
  };
  return img;
}

function makeHelpTip(ariaLabel, tipText, isDark = false) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = isDark ? "help-tip help-tip--dark" : "help-tip";
  btn.setAttribute("aria-label", ariaLabel);
  btn.setAttribute("data-tip", tipText);
  btn.textContent = "?";
  return btn;
}

function shortCur(cur) {
  if (cur === "Chaos") return "C";
  if (cur === "Div") return "Div";
  if (cur === "Ex") return "Ex";
  return cur || "";
}

function makeRouteIconsSpan(buyCur, sellCur, cls = "flips-route-icons") {
  const span = document.createElement("span");
  span.className = cls;
  span.appendChild(makeImg(currencyIconUrl(buyCur), buyCur));
  const arrow = document.createElement("span");
  arrow.textContent = "→";
  span.appendChild(arrow);
  span.appendChild(makeImg(currencyIconUrl(sellCur), sellCur));
  return span;
}

function makeRuSubEl(name, nameRu) {
  const ru = getRuSubtitle(name, nameRu);
  if (!ru) return null;
  const el = document.createElement("div");
  el.className = "flips-ru-sub";
  el.textContent = ru;
  return el;
}

function lookupKnownRuName(typedName) {
  const q = String(typedName ?? "").trim().toLowerCase();
  if (!q || !state.data) return "";
  const pools = [
    ...(Array.isArray(state.data.flips) ? state.data.flips : []),
    ...(Array.isArray(state.data.liquidExPairs) ? state.data.liquidExPairs : [])
  ];
  for (const item of pools) {
    if (!item) continue;
    if (String(item.name ?? "").trim().toLowerCase() === q) {
      return getRuSubtitle(item.name, item.nameRu);
    }
  }
  return "";
}

function makeOrderRouteBadge(buyCur, sellCur) {
  const span = document.createElement("span");
  span.className = "flips-order-route-badge";
  span.appendChild(makeImg(currencyIconUrl(buyCur), buyCur));
  const txt = document.createElement("span");
  txt.textContent = `${buyCur} → ${sellCur}`;
  span.appendChild(txt);
  span.appendChild(makeImg(currencyIconUrl(sellCur), sellCur));
  return span;
}

let toastTimer = null;
function showToast(message, options = {}) {
  if (!els.copyToast) return;
  const { actionLabel = "", onAction = null, durationMs = 2200 } = options || {};
  els.copyToast.textContent = "";

  const msgSpan = document.createElement("span");
  msgSpan.textContent = message;
  els.copyToast.appendChild(msgSpan);

  if (actionLabel && typeof onAction === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-undo-btn";
    btn.textContent = actionLabel;
    btn.addEventListener("click", () => {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      els.copyToast.classList.remove("is-visible");
      onAction();
    });
    els.copyToast.appendChild(btn);
  }

  els.copyToast.classList.add("is-visible");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.copyToast.classList.remove("is-visible");
    toastTimer = null;
  }, durationMs);
}

async function copyItemName(name) {
  if (!name) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(name);
    } else {
      const ta = document.createElement("textarea");
      ta.value = name;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    showToast(`Скопировано для поиска в игре: ${name}`);
  } catch {
    showToast(`Не удалось скопировать: ${name}`);
  }
}

// =========================================================================
// 1. Meta, Base Rates & Bank Panel
// =========================================================================

function renderMetaAndRates(data) {
  const meta = data?.meta || {};
  const rates = data?.rates || {};

  const iso = meta.hourIsoUtc || meta.generatedAtUtc;
  const age = formatRelativeAge(iso);
  const utcHour = formatUtcHour(iso);
  const timePart = utcHour ? `${utcHour} (${age})` : age;
  const marketsCount = Number.isFinite(meta.activeMarkets)
    ? meta.activeMarkets
    : (Array.isArray(data?.flips) ? data.flips.length : null);
  const marketsInfo = Number.isFinite(marketsCount) ? ` · ${fmtNum(marketsCount, 0)} пар` : "";
  if (els.freshnessBadge) {
    els.freshnessBadge.textContent = `Снимок GGG CDN · ${timePart}${marketsInfo}`;
  }
  if (els.quickNavPairsCount && Number.isFinite(marketsCount)) {
    els.quickNavPairsCount.textContent = fmtNum(marketsCount, 0);
  }

  if (els.rateExPerDiv) els.rateExPerDiv.textContent = `${fmtNum(rates.exPerDiv, 1)} Ex`;
  if (els.rateDivExVol) els.rateDivExVol.textContent = `Оборот пары: ${fmtVol(rates.divExVolDiv)} Div/ч`;

  if (els.rateChaosPerDiv) els.rateChaosPerDiv.textContent = `${fmtNum(rates.chaosPerDiv, 2)} Chaos`;
  if (els.rateDivChaosVol) els.rateDivChaosVol.textContent = `Оборот пары: ${fmtVol(rates.divChaosVolDiv)} Div/ч`;

  if (els.rateExPerChaos) els.rateExPerChaos.textContent = `${fmtNum(rates.exPerChaos, 2)} Ex`;
  if (els.rateChaosExVol) els.rateChaosExVol.textContent = `Оборот пары: ${fmtVol(rates.chaosExVolChaos)} Chaos/ч`;

  const triMain = Number(rates.triangleDivChaosExDivPct);
  if (els.rateTrianglePct) {
    els.rateTrianglePct.textContent = fmtPct(triMain, true);
    els.rateTrianglePct.classList.toggle("flips-val-pos", Number.isFinite(triMain) && triMain > 0);
    els.rateTrianglePct.classList.toggle("flips-val-neg", Number.isFinite(triMain) && triMain < 0);
  }
  if (els.rateTriangleRev) {
    els.rateTriangleRev.textContent = `Div → Ex → Chaos → Div: ${fmtPct(rates.triangleDivExChaosDivPct, true)}`;
  }

  // Update placeholders for rate overrides with live snapshot rates
  if (els.overrideChaosPerDiv && Number.isFinite(rates.chaosPerDiv)) {
    els.overrideChaosPerDiv.placeholder = `${fmtNum(rates.chaosPerDiv, 2)} (GGG)`;
  }
  if (els.overrideExPerDiv && Number.isFinite(rates.exPerDiv)) {
    els.overrideExPerDiv.placeholder = `${fmtNum(rates.exPerDiv, 1)} (GGG)`;
  }
}

function hydrateBankInputs() {
  const { bank, strategy, rateOverrides, goldCosts } = state.persisted;
  if (els.bankChaos) els.bankChaos.value = String(bank.chaos);
  if (els.bankDiv) els.bankDiv.value = String(bank.div);
  if (els.bankEx) els.bankEx.value = String(bank.ex);
  if (els.bankGold) els.bankGold.value = String(bank.goldMln);
  if (els.bankTarget) els.bankTarget.value = String(bank.targetDiv);

  if (els.overrideChaosPerDiv) {
    els.overrideChaosPerDiv.value = rateOverrides.chaosPerDiv ? String(rateOverrides.chaosPerDiv) : "";
  }
  if (els.overrideExPerDiv) {
    els.overrideExPerDiv.value = rateOverrides.exPerDiv ? String(rateOverrides.exPerDiv) : "";
  }
  if (els.goldCostEx) els.goldCostEx.value = String(goldCosts.Ex);
  if (els.goldCostChaos) els.goldCostChaos.value = String(goldCosts.Chaos);
  if (els.goldCostDiv) els.goldCostDiv.value = String(goldCosts.Div);
  if (els.goldCostItem) els.goldCostItem.value = String(goldCosts.item);

  document.querySelectorAll(".flips-strategy-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.getAttribute("data-strategy") === strategy);
  });
}

function renderBankSummary() {
  const rates = getEffectiveRates();
  const today = getTodayEarned();
  const summary = computeBankSummary(state.persisted.bank, rates, today.profitDiv);

  if (els.bankTotalDiv) {
    const todayNote = today.profitDiv > 0 ? ` (+${fmtNum(today.profitDiv, 2)} сегодня)` : "";
    els.bankTotalDiv.textContent = `${fmtNum(summary.totalDiv, 1)} Div${todayNote}`;
  }
  if (els.bankTotalEquiv) {
    els.bankTotalEquiv.textContent = `≈ ${fmtNum(Math.round(summary.totalChaosEquiv), 0)} Chaos · ${fmtNum(Math.round(summary.totalExEquiv), 0)} Ex (весь банк целиком)`;
  }
  if (els.bankRemainingDiv) {
    els.bankRemainingDiv.textContent = `${fmtNum(summary.remainingDiv, 1)} Div`;
  }
  if (els.bankGoldLimit) {
    els.bankGoldLimit.textContent = `~${fmtGold(summary.goldLimitPerDiv)} голды`;
  }
  if (els.bankProgressBar) {
    els.bankProgressBar.style.width = `${summary.progressPct.toFixed(1)}%`;
  }
  if (els.bankProgressPct) {
    els.bankProgressPct.textContent = `${fmtNum(summary.progressPct, 1)}%`;
  }
}

// =========================================================================
// 2. Advisor & Chaos vs Ex Comparison
// =========================================================================

function renderAdvisor() {
  if (!els.advisorSlotsGrid) return;
  if (!state.data || !Array.isArray(state.data.flips)) {
    els.advisorSlotsGrid.textContent = "";
    const empty = document.createElement("div");
    empty.className = "flips-empty-card";
    empty.textContent = "Нет данных GGG CDN, чтобы собрать список слотов.";
    els.advisorSlotsGrid.appendChild(empty);
    return;
  }

  const rates = getEffectiveRates();
  const today = getTodayEarned();
  const plan = buildBankStrategy({
    flips: state.data.flips,
    rates,
    bank: state.persisted.bank,
    goldCosts: state.persisted.goldCosts,
    strategy: state.persisted.strategy,
    todayEarnedDiv: today.profitDiv
  });

  const { chaosContour, exContour, verdict } = plan.comparison;

  if (els.contourChaosDivhr) els.contourChaosDivhr.textContent = `+${fmtNum(chaosContour.topDivPerHour, 1)} Div/ч`;
  if (els.contourChaosSpread) els.contourChaosSpread.textContent = `~${fmtNum(chaosContour.avgSpreadPct, 1)}%`;
  if (els.contourChaosGold) els.contourChaosGold.textContent = `~${fmtGold(chaosContour.avgGoldPerDiv)}`;

  if (els.contourExDivhr) els.contourExDivhr.textContent = `+${fmtNum(exContour.topDivPerHour, 1)} Div/ч`;
  if (els.contourExSpread) els.contourExSpread.textContent = `~${fmtNum(exContour.avgSpreadPct, 1)}%`;
  if (els.contourExGold) els.contourExGold.textContent = `~${fmtGold(exContour.avgGoldPerDiv)}`;

  els.contourChaosCard?.classList.toggle("is-winner", verdict.winner === "chaos" || verdict.winner === "hybrid");
  els.contourExCard?.classList.toggle("is-winner", verdict.winner === "ex");

  if (els.advisorVerdictHeadline) els.advisorVerdictHeadline.textContent = verdict.headline;
  if (els.advisorVerdictDetail) els.advisorVerdictDetail.textContent = verdict.detail;
  els.advisorVerdict?.classList.toggle("is-ex", verdict.winner === "ex");

  renderCurrencyPrep(plan.currencyPrep, plan.slots.length);

  // Render recommended slots
  els.advisorSlotsGrid.textContent = "";
  if (plan.slots.length === 0) {
    const empty = document.createElement("div");
    empty.className = "flips-empty-card";
    empty.textContent = "Не найдено ликвидных слотов под текущие параметры.";
    els.advisorSlotsGrid.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const slot of plan.slots) {
    const item = slot.item;
    const card = document.createElement("article");
    card.className = "flips-slot-card";

    // Top: icon + title + role/route
    const top = document.createElement("div");
    top.className = "flips-slot-top";

    const inv = document.createElement("span");
    inv.className = "inv-slot inv-slot-sm";
    inv.appendChild(makeImg(item.iconUrl, item.name));
    top.appendChild(inv);

    const titleWrap = document.createElement("div");
    titleWrap.className = "flips-slot-title-wrap";

    const displayName = humanizeItemName(item.name || item.baseItemTypeId);
    const nameEl = document.createElement("div");
    nameEl.className = "flips-slot-name";
    nameEl.textContent = displayName;
    nameEl.title = displayName;
    titleWrap.appendChild(nameEl);

    const ruEl = makeRuSubEl(displayName, item.nameRu);
    if (ruEl) titleWrap.appendChild(ruEl);

    const roleRow = document.createElement("div");
    roleRow.className = "flips-slot-role";
    roleRow.appendChild(makeRouteIconsSpan(item.buyCurrency, item.sellCurrency));
    const roleSpan = document.createElement("span");
    roleSpan.textContent = slot.roleLabel;
    roleRow.appendChild(roleSpan);
    titleWrap.appendChild(roleRow);

    top.appendChild(titleWrap);
    card.appendChild(top);

    // Metrics
    const metrics = document.createElement("div");
    metrics.className = "flips-slot-metrics num";

    const mTurnover = document.createElement("div");
    const slotUpm = computeTurnoverPerMinute(slot.narrowUnitsPerHour);
    const upmSuffix = slotUpm.unitsPerMin > 0 ? ` (${slotUpm.label})` : "";
    mTurnover.textContent = `Рынок · Товар: ~${fmtVol(slot.narrowUnitsPerHour)} шт/ч${upmSuffix} · Обмен на: ~${fmtVol(slot.narrowDivPerHour)} Div/ч`;
    metrics.appendChild(mTurnover);

    const mBuy = document.createElement("div");
    const buyStrong = document.createElement("strong");
    const curLabel = item.buyCurrency === "Chaos" ? "C" : item.buyCurrency === "Div" ? "D" : "Ex";
    buyStrong.textContent = `Брать: ${fmtNum(slot.recommendedQty, 0)} шт (~${fmtPrice(slot.spendBuyCur)} ${curLabel} / ${fmtNum(slot.spendDiv, 1)} D)`;
    mBuy.appendChild(buyStrong);
    metrics.appendChild(mBuy);

    const mGold = document.createElement("div");
    mGold.textContent = `Голда/+1 Div: ~${fmtGold(slot.goldPerDiv)} · Осторожный спред: ~+${fmtNum(slot.consSpreadPct, 1)}%`;
    metrics.appendChild(mGold);

    card.appendChild(metrics);

    // Footer: profit/h + button
    const foot = document.createElement("div");
    foot.className = "flips-slot-foot";

    const profitEl = document.createElement("span");
    profitEl.className = "flips-slot-profit num";
    profitEl.textContent = `Твой доход: ~+${fmtNum(slot.estDivPerHour, 2)} Div/ч`;
    foot.appendChild(profitEl);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-sm";
    btn.textContent = "В калькулятор";
    btn.addEventListener("click", () => {
      loadItemIntoCalculator(item, false, slot.recommendedQty);
      els.calculator?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    foot.appendChild(btn);

    card.appendChild(foot);
    frag.appendChild(card);
  }
  els.advisorSlotsGrid.appendChild(frag);
}

function renderCurrencyPrep(prep, slotsCount) {
  const panel = els.advisorPrepPanel;
  if (!panel) return;

  panel.textContent = "";
  if (!prep || slotsCount === 0) {
    panel.hidden = true;
    panel.classList.remove("is-ready");
    return;
  }

  panel.hidden = false;

  if (prep.allCovered) {
    panel.classList.add("is-ready");
    const row = document.createElement("div");
    row.className = "flips-prep-ready-row";

    const badge = document.createElement("span");
    badge.className = "badge badge-emerald";
    badge.textContent = "Шаг 0 · Готово";
    row.appendChild(badge);

    const text = document.createElement("span");
    text.textContent = "Валюты на руках хватает на все слоты — можно ставить ордера сразу!";
    row.appendChild(text);

    panel.appendChild(row);
    return;
  }

  panel.classList.remove("is-ready");

  const head = document.createElement("div");
  head.className = "flips-prep-head";

  const title = document.createElement("strong");
  title.textContent = "Шаг 0 · Подготовка валюты под сетку";
  head.appendChild(title);

  const reqParts = [];
  if (prep.needChaos > 0) reqParts.push(`${fmtNum(Math.round(prep.needChaos), 0)} Chaos`);
  if (prep.needDiv > 0) reqParts.push(`${fmtNum(prep.needDiv, 1)} Div`);
  if (prep.needEx > 0) reqParts.push(`${fmtNum(Math.round(prep.needEx), 0)} Ex`);
  if (reqParts.length > 0) {
    const reqSpan = document.createElement("span");
    reqSpan.className = "flips-prep-req num";
    reqSpan.textContent = `На старт всех слотов нужно: ${reqParts.join(" · ")}`;
    head.appendChild(reqSpan);
  }
  panel.appendChild(head);

  const list = document.createElement("div");
  list.className = "flips-prep-list";

  for (const action of prep.actions) {
    const itemEl = document.createElement("div");
    itemEl.className = "flips-prep-item";

    const itemHead = document.createElement("div");
    itemHead.className = "flips-prep-item-head";

    const curWrap = document.createElement("div");
    curWrap.className = "flips-prep-cur";
    curWrap.appendChild(makeImg(currencyIconUrl(action.currency), action.currency, "flips-inline-icon"));
    const deficitLabel = document.createElement("strong");
    deficitLabel.className = "num";
    if (action.currency === "Div") {
      deficitLabel.textContent = `Не хватает ~${fmtNum(action.deficitDiv, 1)} Div`;
    } else {
      deficitLabel.textContent = `Не хватает ~${fmtNum(Math.round(action.deficitAmount), 0)} ${action.currency} (~${fmtNum(action.deficitDiv, 1)} Div)`;
    }
    curWrap.appendChild(deficitLabel);
    itemHead.appendChild(curWrap);

    if (action.conversionItem) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm flips-prep-calc-btn";
      btn.textContent = "В калькулятор";
      btn.addEventListener("click", () => {
        loadItemIntoCalculator(action.conversionItem, false, action.recommendedQty);
        els.calculator?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      itemHead.appendChild(btn);
    }

    itemEl.appendChild(itemHead);

    if (action.conversionItem) {
      const convRu = getRuSubtitle(action.conversionItem.name, action.conversionItem.nameRu);
      if (convRu) {
        const convRuEl = document.createElement("div");
        convRuEl.className = "flips-ru-sub";
        convRuEl.textContent = `${action.conversionItem.name} — ${convRu}`;
        itemEl.appendChild(convRuEl);
      }
    }

    const pMain = document.createElement("div");
    pMain.className = "flips-prep-line";
    const mainTag = document.createElement("span");
    mainTag.className = "flips-prep-tag is-profit";
    mainTag.textContent = action.conversionItem ? "В плюс:" : "Порядок:";
    pMain.appendChild(mainTag);
    pMain.appendChild(document.createTextNode(` ${action.profitText}`));
    itemEl.appendChild(pMain);

    if (action.fastText) {
      const pFast = document.createElement("div");
      pFast.className = "flips-prep-line is-fast";
      const fastTag = document.createElement("span");
      fastTag.className = "flips-prep-tag";
      fastTag.textContent = "Быстро:";
      pFast.appendChild(fastTag);
      pFast.appendChild(document.createTextNode(` ${action.fastText}`));
      itemEl.appendChild(pFast);
    }

    if (action.overlapNote) {
      const pOverlap = document.createElement("div");
      pOverlap.className = "flips-prep-line is-fast";
      const noteTag = document.createElement("span");
      noteTag.className = "flips-prep-tag";
      noteTag.textContent = "Порядок:";
      pOverlap.appendChild(noteTag);
      pOverlap.appendChild(document.createTextNode(` ${action.overlapNote}`));
      itemEl.appendChild(pOverlap);
    }

    list.appendChild(itemEl);
  }

  panel.appendChild(list);
}

// =========================================================================
// 3. Live Alt Order-Book Calculator
// =========================================================================

function getDefaultBudgetForCurrency(currency) {
  if (currency === "Div") return 10;
  if (currency === "Chaos") return 200;
  return 1000;
}

function getBuyPricePerUnitFromInput() {
  const raw = Number(els.calcBuyPrice?.value);
  if (!Number.isFinite(raw) || raw <= 0) return NaN;
  return state.calc.buyFmt === "cur-per-item" ? 1 / raw : raw;
}

function getSellPricePerUnitFromInput() {
  const raw = Number(els.calcSellPrice?.value);
  if (!Number.isFinite(raw) || raw <= 0) return NaN;
  return state.calc.sellFmt === "cur-per-item" ? 1 / raw : raw;
}

function setBuyInputFromPricePerUnit(pricePerUnit) {
  if (!els.calcBuyPrice) return;
  if (!Number.isFinite(pricePerUnit) || pricePerUnit <= 0) {
    els.calcBuyPrice.value = "";
    return;
  }
  const displayVal = state.calc.buyFmt === "cur-per-item" ? 1 / pricePerUnit : pricePerUnit;
  els.calcBuyPrice.value = formatRateInput(displayVal);
}

function setSellInputFromPricePerUnit(pricePerUnit) {
  if (!els.calcSellPrice) return;
  if (!Number.isFinite(pricePerUnit) || pricePerUnit <= 0) {
    els.calcSellPrice.value = "";
    return;
  }
  const displayVal = state.calc.sellFmt === "cur-per-item" ? 1 / pricePerUnit : pricePerUnit;
  els.calcSellPrice.value = formatRateInput(displayVal);
}

function syncBudgetFromUnits() {
  const pricePerUnit = getBuyPricePerUnitFromInput();
  const units = Math.max(1, Math.floor(Number(els.calcUnits?.value) || 0));
  if (Number.isFinite(pricePerUnit) && pricePerUnit > 0 && els.calcBudget) {
    els.calcBudget.value = formatRateInput(units * pricePerUnit);
  }
}

function syncUnitsFromBudget() {
  const pricePerUnit = getBuyPricePerUnitFromInput();
  const budget = Number(els.calcBudget?.value);
  if (Number.isFinite(pricePerUnit) && pricePerUnit > 0 && Number.isFinite(budget) && budget > 0 && els.calcUnits) {
    const units = Math.max(1, Math.floor(budget / pricePerUnit));
    els.calcUnits.value = String(units);
  }
}

function loadItemIntoCalculator(item, isInPairTab, presetUnits = null) {
  if (!item) return;

  const iconUrl = safeIconUrl(item.iconUrl);
  const narrowUph = narrowUnitsPerHour(item);
  const legTurnovers = computeLegTurnovers(item);

  if (isInPairTab) {
    const exVwap = Number(item.exVwap) || 0;
    const divVwap = Number(item.divVwap) || 0;
    const suggestedSellEx = exVwap > 0 ? exVwap * 1.15 : 0;

    state.selectedKey = `in-pair-ex:${item.baseItemTypeId}`;
    const displayName = humanizeItemName(item.name || item.baseItemTypeId);
    state.calc = {
      ...state.calc,
      name: displayName,
      nameRu: getRuSubtitle(displayName, item.nameRu),
      iconUrl,
      route: "in-pair",
      buyCurrency: "Ex",
      sellCurrency: "Ex",
      crossSellCurrency: "Div",
      buyVwap: exVwap,
      sellVwap: divVwap,
      inPairSellHint: suggestedSellEx,
      unitsPerDiv: Number(item.unitsPerDiv) || 0,
      narrowUnitsPerHour: narrowUph,
      narrowDivPerHour: Number(item.divVolPerHour) || 0,
      legTurnovers,
      mode: "inpair",
      sellOverridePair: null,
      buyFmt: resolveGameRatioFormat(exVwap, "buy"),
      sellFmt: resolveGameRatioFormat(suggestedSellEx, "sell")
    };
  } else {
    const buyCur = item.buyCurrency || "Ex";
    const sellCur = item.sellCurrency || "Div";
    const buyVwap = Number(item.buyVwap) || 0;
    const sellVwap = Number(item.sellVwap) || 0;
    const inPairHint = buyVwap > 0 ? buyVwap * 1.15 : 0;
    const route = item.route || (buyCur === sellCur ? "in-pair" : `${buyCur.toLowerCase()}-to-${sellCur.toLowerCase()}`);

    state.selectedKey = item.id || `${route}:${item.baseItemTypeId}`;
    const displayName = humanizeItemName(item.name || item.baseItemTypeId);
    state.calc = {
      ...state.calc,
      name: displayName,
      nameRu: getRuSubtitle(displayName, item.nameRu),
      iconUrl,
      route,
      buyCurrency: buyCur,
      sellCurrency: sellCur,
      crossSellCurrency: sellCur,
      buyVwap,
      sellVwap,
      inPairSellHint: inPairHint,
      unitsPerDiv: Number(item.unitsPerDiv) || 0,
      narrowUnitsPerHour: narrowUph,
      narrowDivPerHour: Number(item.minLegDivEquiv) || 0,
      legTurnovers,
      mode: route === "in-pair" ? "inpair" : "cross",
      sellOverridePair: null,
      buyFmt: resolveGameRatioFormat(buyVwap, "buy"),
      sellFmt: resolveGameRatioFormat(sellVwap, "sell")
    };
  }

  syncCalculatorUI(true, presetUnits);
  renderTable();
}

function applyCalcRoute(route) {
  const c = state.calc;
  if (!route || route === c.route) return;

  c.route = route;
  c.sellOverridePair = null;
  if (route === "chaos-to-div") {
    c.buyCurrency = "Chaos";
    c.sellCurrency = "Div";
    c.crossSellCurrency = "Div";
    c.mode = "cross";
    c.buyFmt = "item-per-cur";
    c.sellFmt = "cur-per-item";
  } else if (route === "div-to-chaos") {
    c.buyCurrency = "Div";
    c.sellCurrency = "Chaos";
    c.crossSellCurrency = "Chaos";
    c.mode = "cross";
    c.buyFmt = "cur-per-item";
    c.sellFmt = "item-per-cur";
  } else if (route === "ex-to-div") {
    c.buyCurrency = "Ex";
    c.sellCurrency = "Div";
    c.crossSellCurrency = "Div";
    c.mode = "cross";
    c.buyFmt = "item-per-cur";
    c.sellFmt = "cur-per-item";
  } else if (route === "div-to-ex") {
    c.buyCurrency = "Div";
    c.sellCurrency = "Ex";
    c.crossSellCurrency = "Ex";
    c.mode = "cross";
    c.buyFmt = "cur-per-item";
    c.sellFmt = "item-per-cur";
  } else if (route === "in-pair") {
    const baseCur = c.buyCurrency || "Ex";
    c.buyCurrency = baseCur;
    c.sellCurrency = baseCur;
    c.mode = "inpair";
    c.buyFmt = baseCur === "Div" ? "cur-per-item" : "item-per-cur";
    c.sellFmt = c.buyFmt;
  }

  syncCalculatorUI(false);
}

function setWallMode(mode) {
  if (mode !== "front" && mode !== "in-wall") return;
  if (state.calc.wallMode === mode && !state.calc.sellOverridePair) return;
  state.calc.wallMode = mode;
  state.calc.sellOverridePair = null;
  updateWallModeButtonsUI();
  recalculateAndRenderKPIs();
}

function updateWallModeButtonsUI() {
  const mode = state.calc.wallMode;
  els.wallModeFront?.classList.toggle("is-active", mode === "front");
  els.wallModeInwall?.classList.toggle("is-active", mode === "in-wall");
  els.wallCardFront?.classList.toggle("is-active", mode === "front");
  els.wallCardInwall?.classList.toggle("is-active", mode === "in-wall");
}

function shortRatioTag(format, side) {
  if (side === "sell") {
    return format === "item-per-cur" ? "X : 1" : "1 : X";
  }
  return format === "cur-per-item" ? "X : 1" : "1 : X";
}

function updateFormatButtonsUI() {
  const c = state.calc;
  const buyCur = c.buyCurrency;
  const sellCur = c.sellCurrency;

  if (els.buyFmtItemPerCur) {
    els.buyFmtItemPerCur.textContent = `1 : X (1 шт = X ${buyCur})`;
    els.buyFmtItemPerCur.classList.toggle("is-active", c.buyFmt === "item-per-cur");
  }
  if (els.buyFmtCurPerItem) {
    els.buyFmtCurPerItem.textContent = `X : 1 (X шт = 1 ${buyCur})`;
    els.buyFmtCurPerItem.classList.toggle("is-active", c.buyFmt === "cur-per-item");
  }
  if (els.calcBuyPriceLabel) {
    const fmtTag = shortRatioTag(c.buyFmt, "buy");
    els.calcBuyPriceLabel.textContent = `Плотная стенка конкурентов (покупка · ${fmtTag})`;
  }

  if (els.sellFmtCurPerItem) {
    els.sellFmtCurPerItem.textContent = `1 : X (1 ${sellCur} = X шт)`;
    els.sellFmtCurPerItem.classList.toggle("is-active", c.sellFmt === "cur-per-item");
  }
  if (els.sellFmtItemPerCur) {
    els.sellFmtItemPerCur.textContent = `X : 1 (X ${sellCur} = 1 шт)`;
    els.sellFmtItemPerCur.classList.toggle("is-active", c.sellFmt === "item-per-cur");
  }
  if (els.calcSellPriceLabel) {
    const fmtTag = shortRatioTag(c.sellFmt, "sell");
    els.calcSellPriceLabel.textContent = `Плотная стенка конкурентов (продажа · ${fmtTag})`;
  }

  if (els.calcStep1CurLabel) els.calcStep1CurLabel.textContent = buyCur;
  if (els.calcStep2CurLabel) els.calcStep2CurLabel.textContent = sellCur;
  if (els.calcBudgetUnit) els.calcBudgetUnit.textContent = buyCur;

  document.querySelectorAll(".flips-calc-route-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.getAttribute("data-calc-route") === c.route);
  });
}

function updateVwapHintsUI() {
  const c = state.calc;
  const activeSellCurrency = c.mode === "inpair" ? c.buyCurrency : c.sellCurrency;

  if (els.calcBuyHint) {
    const vwapBuyRate = c.buyVwap > 0
      ? (c.buyFmt === "cur-per-item" ? 1 / c.buyVwap : c.buyVwap)
      : 0;
    const vwapBuyDisp = vwapBuyRate > 0
      ? formatGameAltMirror(vwapBuyRate, c.buyFmt, "buy", c.buyCurrency)
      : "—";
    els.calcBuyHint.textContent = `Стенка из Competing (Alt) · ср. цена: ${vwapBuyDisp}`;
  }
  if (els.calcSellHint) {
    const refVal = c.mode === "inpair" ? c.buyVwap : c.sellVwap;
    const vwapSellRate = refVal > 0
      ? (c.sellFmt === "cur-per-item" ? 1 / refVal : refVal)
      : 0;
    const vwapSellDisp = vwapSellRate > 0
      ? formatGameAltMirror(vwapSellRate, c.sellFmt, "sell", activeSellCurrency)
      : "—";
    els.calcSellHint.textContent = `Стенка из Competing (Alt) · ср. цена: ${vwapSellDisp}`;
  }
}

function renderInvertHintBanner(container, side, rateVal, hint) {
  if (!container) return;
  container.textContent = "";
  if (!hint || !hint.inverted) {
    container.hidden = true;
    return;
  }

  container.hidden = false;
  const rateText = formatRateInput(rateVal);
  const targetShort = shortRatioTag(hint.suggestedFormat, side);

  const msg = document.createElement("span");
  msg.className = "flips-invert-hint-text";
  msg.textContent = `Похоже на перевёрнутый формат: для ${rateText} ближе к рынку «${targetShort}» → ${hint.suggestedMirror}`;
  container.appendChild(msg);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "flips-invert-hint-btn";
  btn.textContent = `Переключить на «${targetShort}» (оставить ${rateText})`;
  btn.addEventListener("click", () => {
    if (side === "buy") {
      state.calc.buyFmt = hint.suggestedFormat;
      state.calc.sellOverridePair = null;
      updateFormatButtonsUI();
      updateVwapHintsUI();
      syncBudgetFromUnits();
      recalculateAndRenderKPIs();
    } else {
      state.calc.sellFmt = hint.suggestedFormat;
      state.calc.sellOverridePair = null;
      updateFormatButtonsUI();
      updateVwapHintsUI();
      recalculateAndRenderKPIs();
    }
  });
  container.appendChild(btn);
}

function renderAltMirrorsAndInvertHints(buyWallRate, sellWallRate) {
  const c = state.calc;

  if (els.calcBuyMirror) {
    const buyMirror = formatGameAltMirror(buyWallRate, c.buyFmt, "buy", c.buyCurrency);
    if (buyMirror) {
      els.calcBuyMirror.hidden = false;
      els.calcBuyMirror.textContent = `Как в игре (Alt): ${buyMirror}`;
    } else {
      els.calcBuyMirror.hidden = true;
      els.calcBuyMirror.textContent = "";
    }
  }

  if (els.calcSellMirror) {
    const sellMirror = formatGameAltMirror(sellWallRate, c.sellFmt, "sell", c.sellCurrency);
    if (sellMirror) {
      els.calcSellMirror.hidden = false;
      els.calcSellMirror.textContent = `Как в игре (Alt): ${sellMirror}`;
    } else {
      els.calcSellMirror.hidden = true;
      els.calcSellMirror.textContent = "";
    }
  }

  const buyHint = detectInvertedRatioHint(buyWallRate, c.buyFmt, c.buyVwap, "buy", c.buyCurrency);
  renderInvertHintBanner(els.calcBuyInvertHint, "buy", buyWallRate, buyHint);

  const sellRefVwap = c.mode === "inpair" ? c.buyVwap : c.sellVwap;
  const sellHint = detectInvertedRatioHint(sellWallRate, c.sellFmt, sellRefVwap, "sell", c.sellCurrency);
  renderInvertHintBanner(els.calcSellInvertHint, "sell", sellWallRate, sellHint);
}

function syncCalculatorUI(resetInputs = false, presetUnits = null) {
  const c = state.calc;
  const activeSellCurrency = c.mode === "inpair" ? c.buyCurrency : c.sellCurrency;
  c.sellCurrency = activeSellCurrency;

  if (els.calcIcon) {
    delete els.calcIcon.dataset.fallbackStep;
    els.calcIcon.hidden = false;
    const oldFallback = els.calcIcon.parentElement?.querySelector(".flips-icon-fallback");
    if (oldFallback) oldFallback.remove();
    els.calcIcon.src = safeIconUrl(c.iconUrl);
    els.calcIcon.alt = c.name || "Выбранный предмет";
    els.calcIcon.onerror = () => {
      const step = Number(els.calcIcon.dataset.fallbackStep || "0");
      if (step === 0 && !els.calcIcon.src.endsWith("chaos.png")) {
        els.calcIcon.dataset.fallbackStep = "1";
        els.calcIcon.src = "./assets/icons/chaos.png";
      } else if (step <= 1 && !els.calcIcon.src.endsWith("divine.png")) {
        els.calcIcon.dataset.fallbackStep = "2";
        els.calcIcon.src = FALLBACK_ICON_URL;
      }
    };
  }
  if (els.calcName && els.calcName.value !== c.name) {
    els.calcName.value = c.name || "";
  }
  if (els.calcNameRu) {
    const ruSub = getRuSubtitle(c.name, c.nameRu);
    els.calcNameRu.textContent = ruSub;
    els.calcNameRu.hidden = !ruSub;
  }
  if (els.calcCopyBtn) els.calcCopyBtn.hidden = !c.name;

  if (els.calcMeta) {
    const routeText = `${c.buyCurrency} → ${activeSellCurrency}`;
    const perDivText = c.unitsPerDiv > 0 ? ` · ~${fmtNum(c.unitsPerDiv, 1)} шт = 1 Div` : "";
    els.calcMeta.textContent = c.name
      ? `Маршрут: ${routeText}${perDivText}`
      : "Кликни по слоту/таблице или впиши свой лот вручную и выбери маршрут.";
  }

  updateFormatButtonsUI();
  updateWallModeButtonsUI();

  if (resetInputs) {
    if (c.buyVwap > 0) setBuyInputFromPricePerUnit(c.buyVwap);
    const targetSell = c.mode === "inpair" ? c.inPairSellHint : c.sellVwap;
    if (targetSell > 0) setSellInputFromPricePerUnit(targetSell);

    if (presetUnits && presetUnits >= 1 && els.calcUnits) {
      els.calcUnits.value = String(Math.floor(presetUnits));
      syncBudgetFromUnits();
    } else if (els.calcBudget) {
      els.calcBudget.value = String(getDefaultBudgetForCurrency(c.buyCurrency));
      syncUnitsFromBudget();
    }
  }

  updateVwapHintsUI();

  recalculateAndRenderKPIs();
}

function renderWholePairPill(container, { wantAmt, wantIcon, wantLabel, haveAmt, haveIcon, haveLabel }) {
  if (!container) return;
  container.textContent = "";

  const wTag = document.createElement("span");
  wTag.textContent = `I WANT ${fmtNum(wantAmt, 0)}`;
  container.appendChild(wTag);
  container.appendChild(makeImg(wantIcon, wantLabel));

  const sep = document.createElement("span");
  sep.textContent = " · ";
  container.appendChild(sep);

  const hTag = document.createElement("span");
  hTag.textContent = `I HAVE ${fmtNum(haveAmt, 0)}`;
  container.appendChild(hTag);
  container.appendChild(makeImg(haveIcon, haveLabel));
}

function recalculateAndRenderKPIs() {
  const c = state.calc;
  const rates = getEffectiveRates();
  const buyWallRate = Number(els.calcBuyPrice?.value);
  const sellWallRate = Number(els.calcSellPrice?.value);
  const unitsInput = Math.floor(Number(els.calcUnits?.value) || 0);

  renderAltMirrorsAndInvertHints(buyWallRate, sellWallRate);

  // Market turnover (per hour + per minute), fill window, & share
  const upmInfo = computeTurnoverPerMinute(c.narrowUnitsPerHour);
  const fillInfo = estimateOrderFillWindow(unitsInput, c.narrowUnitsPerHour);

  if (els.calcMarketTurnover) {
    els.calcMarketTurnover.textContent = c.narrowUnitsPerHour > 0
      ? `Рынок: ~${fmtVol(c.narrowUnitsPerHour)} шт. предмета/ч (обмен на ~${fmtVol(c.narrowDivPerHour)} Div/ч)`
      : "Рынок: ручной лот или выбери предмет из снимка";
  }
  if (els.calcMarketUpm) {
    if (upmInfo.unitsPerMin > 0) {
      els.calcMarketUpm.hidden = false;
      els.calcMarketUpm.textContent = `Скорость товара: ${upmInfo.label}`;
    } else {
      els.calcMarketUpm.hidden = true;
      els.calcMarketUpm.textContent = "";
    }
  }
  if (els.calcMarketFill) {
    if (fillInfo.valid && fillInfo.windowLabel) {
      els.calcMarketFill.hidden = false;
      els.calcMarketFill.textContent = fillInfo.windowLabel;
    } else {
      els.calcMarketFill.hidden = true;
      els.calcMarketFill.textContent = "";
    }
  }
  if (els.calcMarketLegs) {
    els.calcMarketLegs.textContent = "";
    const leg = c.legTurnovers;
    const hasBuy = leg && leg.buyUnitsPerHour > 0;
    const hasSell = leg && leg.sellUnitsPerHour > 0;
    const legHelpText =
      "Товар (шт/ч) — сколько штук самого предмета прошло в этом плече за час. Валюта (Ex/Chaos/Div в час) — на какую сумму валюты прошли сделки. Узкое место ограничивает скорость твоего круга.";

    if (c.mode === "inpair" && hasBuy && (!leg.buyCurrency || leg.buyCurrency === c.buyCurrency)) {
      els.calcMarketLegs.hidden = false;
      const row = document.createElement("div");
      row.className = "flips-market-leg-row";
      const lbl = document.createElement("strong");
      lbl.textContent = `Стакан пары (${c.buyCurrency}):`;
      row.appendChild(lbl);
      const buyUpmLabel = computeTurnoverPerMinute(leg.buyUnitsPerHour).label;
      row.appendChild(
        document.createTextNode(
          ` Товар: ${fmtVol(leg.buyUnitsPerHour)} шт/ч (${buyUpmLabel}) · Валюта: ${fmtVol(leg.buyCurrencyVol)} ${c.buyCurrency}/ч (покупка и продажа делят один стакан)`
        )
      );
      row.appendChild(makeHelpTip("Пояснение: Товар и валюта в стакане", legHelpText));
      els.calcMarketLegs.appendChild(row);
    } else if (
      c.mode !== "inpair" &&
      (hasBuy || hasSell) &&
      (!leg.buyCurrency || leg.buyCurrency === c.buyCurrency) &&
      (!leg.sellCurrency || leg.sellCurrency === c.sellCurrency)
    ) {
      els.calcMarketLegs.hidden = false;
      let addedTip = false;
      const appendLegRow = (labelText, unitsPerHour, curVol, curCode, isBottleneck) => {
        const row = document.createElement("div");
        row.className = `flips-market-leg-row${isBottleneck ? " is-bottleneck" : ""}`;
        const lbl = document.createElement("strong");
        lbl.textContent = labelText;
        row.appendChild(lbl);
        const upmLbl = computeTurnoverPerMinute(unitsPerHour).label;
        row.appendChild(
          document.createTextNode(
            ` Товар: ${fmtVol(unitsPerHour)} шт/ч (${upmLbl}) · Валюта: ${fmtVol(curVol)} ${curCode}/ч`
          )
        );
        if (isBottleneck) {
          const tag = document.createElement("span");
          tag.className = "flips-leg-bottleneck";
          tag.textContent = "Узкое место";
          row.appendChild(tag);
        }
        if (!addedTip) {
          row.appendChild(makeHelpTip("Пояснение: Товар и валюта по плечам", legHelpText));
          addedTip = true;
        }
        els.calcMarketLegs.appendChild(row);
      };

      if (hasBuy) {
        const buyCur = leg.buyCurrency || c.buyCurrency;
        appendLegRow(
          `Покупка (за ${buyCur}):`,
          leg.buyUnitsPerHour,
          leg.buyCurrencyVol,
          buyCur,
          leg.bottleneckLeg === "buy"
        );
      }
      if (hasSell) {
        const sellCur = leg.sellCurrency || c.sellCurrency;
        appendLegRow(
          `Продажа (за ${sellCur}):`,
          leg.sellUnitsPerHour,
          leg.sellCurrencyVol,
          sellCur,
          leg.bottleneckLeg === "sell"
        );
      }
    } else {
      els.calcMarketLegs.hidden = true;
    }
  }
  if (els.calcQtyPresets) {
    els.calcQtyPresets.textContent = "";
    if (fillInfo.valid && fillInfo.presets.length > 0) {
      els.calcQtyPresets.hidden = false;
      const labelEl = document.createElement("span");
      labelEl.className = "flips-qty-presets-label";
      labelEl.textContent = "Подбор по времени (≈10% очереди):";
      els.calcQtyPresets.appendChild(labelEl);

      for (const preset of fillInfo.presets) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `flips-qty-preset-btn num${unitsInput === preset.qty ? " is-active" : ""}`;
        btn.textContent = `${preset.label} (${fmtNum(preset.qty, 0)} шт)`;
        btn.addEventListener("click", () => {
          if (els.calcUnits) els.calcUnits.value = String(preset.qty);
          state.calc.sellOverridePair = null;
          syncBudgetFromUnits();
          recalculateAndRenderKPIs();
        });
        els.calcQtyPresets.appendChild(btn);
      }
    } else {
      els.calcQtyPresets.hidden = true;
    }
  }
  const share = computeMarketShare(unitsInput, c.narrowUnitsPerHour);
  if (els.calcMarketShareBadge) {
    els.calcMarketShareBadge.className = "badge num";
    if (share.tier === "fast") {
      els.calcMarketShareBadge.classList.add("badge-emerald");
      els.calcMarketShareBadge.textContent = `🟢 Твоя партия = ${fmtNum(share.sharePct, 1)}% часа (${share.label})`;
    } else if (share.tier === "medium") {
      els.calcMarketShareBadge.classList.add("badge-gold");
      els.calcMarketShareBadge.textContent = `🟡 Твоя партия = ${fmtNum(share.sharePct, 1)}% часа (${share.label})`;
    } else if (share.tier === "slow") {
      els.calcMarketShareBadge.classList.add("badge-crimson");
      els.calcMarketShareBadge.textContent = `🔴 Твоя партия = ${fmtNum(share.sharePct, 1)}% часа (${share.label})`;
    } else {
      els.calcMarketShareBadge.textContent = "Твоя партия: —% часа";
    }
  }

  const cmp = compareWallStrategies({
    units: unitsInput,
    buyWallRate,
    buyFmt: c.buyFmt,
    sellWallRate,
    sellFmt: c.sellFmt,
    buyCurrency: c.buyCurrency,
    sellCurrency: c.sellCurrency,
    stepPct: 1.5,
    rates
  });

  c.lastComparison = cmp;
  const basePlan = c.wallMode === "front" ? cmp.front : cmp.inWall;

  if (!cmp.valid || !basePlan.valid) {
    c.lastPlan = basePlan;
    c.lastGold = null;
    c.lastBreakeven = null;
    if (els.wallFrontProfit) els.wallFrontProfit.textContent = "—";
    if (els.wallFrontOrders) els.wallFrontOrders.textContent = "Покупка: — · Продажа: —";
    if (els.wallInwallProfit) els.wallInwallProfit.textContent = "—";
    if (els.wallInwallOrders) els.wallInwallOrders.textContent = "Покупка: — · Продажа: —";
    if (els.wallCompareVerdict) {
      els.wallCompareVerdict.className = "flips-wall-verdict";
      els.wallCompareVerdict.textContent = "Введите корректные цены плотных стенок и количество.";
    }
    if (els.calcBuyWholeText) els.calcBuyWholeText.textContent = "I WANT — · I HAVE —";
    if (els.calcSellWholeText) els.calcSellWholeText.textContent = "I WANT — · I HAVE —";
    if (els.calcSellAltPairs) els.calcSellAltPairs.textContent = "";
    if (els.calcBreakevenText) els.calcBreakevenText.textContent = "введите корректные цены и количество";
    if (els.kpiProfitDiv) els.kpiProfitDiv.textContent = "— Div";
    if (els.kpiProfit) els.kpiProfit.textContent = "—";
    if (els.kpiRoi) els.kpiRoi.textContent = "—%";
    if (els.kpiRoiLabel) els.kpiRoiLabel.textContent = "на вложенное";
    if (els.kpiSpend) els.kpiSpend.textContent = "—";
    if (els.kpiRevenue) els.kpiRevenue.textContent = "—";
    if (els.kpiGoldRound) els.kpiGoldRound.textContent = "—";
    if (els.kpiGoldPerDiv) els.kpiGoldPerDiv.textContent = "— / +1 Div";
    if (els.kpiUnitsSummary) els.kpiUnitsSummary.textContent = "Партия: — шт.";
    els.kpiProfitCard?.classList.remove("is-positive", "is-warn", "is-negative");
    els.kpiRoiCard?.classList.remove("is-positive", "is-warn", "is-negative");
    els.kpiGoldCard?.classList.remove("is-positive", "is-warn", "is-negative");
    return;
  }

  // Side-by-side wall comparison cards
  const bShort = shortCur(c.buyCurrency);
  const sShort = shortCur(c.sellCurrency);
  const fmtCardProfit = (p) => `${p.profitDiv >= 0 ? "+" : ""}${fmtNum(p.profitDiv, 2)} D (${fmtPct(p.roiPct, true)})`;
  const fmtCardOrders = (p) =>
    `Куп: ${fmtNum(p.buyOrder.want, 0)} шт / ${fmtNum(p.buyOrder.have, 0)} ${bShort} · Прод: ${fmtNum(p.sellOrder.want, 0)} ${sShort} / ${fmtNum(p.sellOrder.have, 0)} шт`;

  if (els.wallFrontProfit) {
    els.wallFrontProfit.textContent = fmtCardProfit(cmp.front);
    els.wallFrontProfit.classList.toggle("flips-val-pos", cmp.front.profitDiv > 0);
    els.wallFrontProfit.classList.toggle("flips-val-neg", cmp.front.profitDiv < 0);
  }
  if (els.wallFrontOrders) els.wallFrontOrders.textContent = fmtCardOrders(cmp.front);

  if (els.wallInwallProfit) {
    els.wallInwallProfit.textContent = fmtCardProfit(cmp.inWall);
    els.wallInwallProfit.classList.toggle("flips-val-pos", cmp.inWall.profitDiv > 0);
    els.wallInwallProfit.classList.toggle("flips-val-neg", cmp.inWall.profitDiv < 0);
  }
  if (els.wallInwallOrders) els.wallInwallOrders.textContent = fmtCardOrders(cmp.inWall);

  if (els.wallCompareVerdict) {
    els.wallCompareVerdict.className = `flips-wall-verdict is-${cmp.decision.tone}`;
    els.wallCompareVerdict.textContent = cmp.decision.text;
  }
  updateWallModeButtonsUI();

  // Apply explicit alternative sell pair 1-to-1 without overwriting wall input or re-shifting
  let plan = basePlan;
  if (c.sellOverridePair && c.sellOverridePair.have === basePlan.units && c.sellOverridePair.want >= 1) {
    const ovWant = Math.round(c.sellOverridePair.want);
    const ovHave = basePlan.units;
    const sellPerDiv =
      c.sellCurrency === "Div" ? 1 : c.sellCurrency === "Chaos" ? rates.chaosPerDiv : rates.exPerDiv;
    const buyPerDiv =
      c.buyCurrency === "Div" ? 1 : c.buyCurrency === "Chaos" ? rates.chaosPerDiv : rates.exPerDiv;
    const revenueDiv = sellPerDiv > 0 ? ovWant / sellPerDiv : 0;
    const profitDiv = revenueDiv - basePlan.spendDiv;
    const profitInBuy =
      c.buyCurrency === c.sellCurrency ? ovWant - basePlan.spendExact : profitDiv * buyPerDiv;
    const roiPct = basePlan.spendDiv > 0 ? (profitDiv / basePlan.spendDiv) * 100 : 0;
    const effPrice = ovWant / ovHave;
    plan = {
      ...basePlan,
      sellOrder: {
        ...basePlan.sellOrder,
        want: ovWant,
        have: ovHave,
        units: ovHave,
        receiveInt: ovWant,
        effectivePricePerUnit: effPrice,
        effectiveRate: c.sellFmt === "cur-per-item" ? ovHave / ovWant : effPrice
      },
      revenueExact: ovWant,
      revenueDiv,
      profitInBuy,
      profitDiv,
      roiPct,
      trafficLight: getRoiTrafficLight(roiPct),
      revenueAmount: ovWant,
      profitInBuyCurrency: profitInBuy,
      profitInDiv: profitDiv
    };
  }
  c.lastPlan = plan;

  // Whole order pairs for Buy (Step 1) — strict integer exchange values
  if (els.calcBuyWholeText) {
    renderWholePairPill(els.calcBuyWholeText, {
      wantAmt: plan.buyOrder.want,
      wantIcon: c.iconUrl,
      wantLabel: c.name,
      haveAmt: plan.buyOrder.have,
      haveIcon: currencyIconUrl(c.buyCurrency),
      haveLabel: c.buyCurrency
    });
  }

  // Breakeven bar (strictly from integer buyOrder.spendInt)
  const be = computeBreakeven({
    units: plan.buyOrder.units,
    spendAmount: plan.buyOrder.spendInt,
    buyCurrency: c.buyCurrency,
    sellCurrency: c.sellCurrency,
    rates
  });
  c.lastBreakeven = be;
  if (els.calcBreakevenText && be.valid) {
    const curPerItemStr = `1 ${c.sellCurrency} : ${formatRateInput(be.unitsPerSellUnit)} шт`;
    const itemPerCurStr = `${formatRateInput(be.pricePerUnitInSell)} ${c.sellCurrency}/шт`;
    const primary = c.sellFmt === "cur-per-item" ? `${curPerItemStr} · ${itemPerCurStr}` : `${itemPerCurStr} · ${curPerItemStr}`;
    els.calcBreakevenText.textContent = `${primary} · Себестоимость ${fmtNum(be.costInDiv, 2)} Div`;
  }

  // Whole order pairs for Sell (Step 2) — strict integer exchange values + 2 clickable alternatives
  if (els.calcSellWholeText) {
    renderWholePairPill(els.calcSellWholeText, {
      wantAmt: plan.sellOrder.want,
      wantIcon: currencyIconUrl(c.sellCurrency),
      wantLabel: c.sellCurrency,
      haveAmt: plan.sellOrder.have,
      haveIcon: c.iconUrl,
      haveLabel: c.name
    });
  }
  const sellPairs = computeWholeOrderPairs({
    side: "sell",
    units: basePlan.sellOrder.have,
    pricePerUnit: basePlan.sellOrder.effectivePricePerUnit
  });
  if (els.calcSellAltPairs) {
    els.calcSellAltPairs.textContent = "";
    if (sellPairs.valid) {
      for (const alt of sellPairs.alternatives) {
        const btn = document.createElement("button");
        btn.type = "button";
        const isPicked =
          c.sellOverridePair &&
          c.sellOverridePair.want === alt.want &&
          c.sellOverridePair.have === alt.have;
        btn.className = `flips-alt-pair-btn num${isPicked ? " is-active" : ""}`;
        const rateStr = c.sellFmt === "cur-per-item"
          ? `1 ${c.sellCurrency} : ${formatRateInput(1 / alt.pricePerUnit)} шт`
          : `${formatRateInput(alt.pricePerUnit)} ${c.sellCurrency}/шт`;
        btn.textContent = `Вариант: ${alt.want} ${c.sellCurrency} за ${alt.have} шт (${rateStr})`;
        btn.addEventListener("click", () => {
          if (isPicked) {
            state.calc.sellOverridePair = null;
          } else {
            if (els.calcUnits && Number(els.calcUnits.value) !== alt.have) {
              els.calcUnits.value = String(alt.have);
              syncBudgetFromUnits();
            }
            state.calc.sellOverridePair = { want: alt.want, have: alt.have };
          }
          recalculateAndRenderKPIs();
        });
        els.calcSellAltPairs.appendChild(btn);
      }
    }
  }

  // Honest integer-only Profit, ROI & Вложил -> Получишь KPIs
  const light = plan.trafficLight;
  const divSign = plan.profitDiv > 0 ? "+" : "";
  const buySign = plan.profitInBuy > 0 ? "+" : "";

  if (els.kpiProfitDiv) els.kpiProfitDiv.textContent = `${divSign}${fmtNum(plan.profitDiv, 2)} Div`;
  if (els.kpiProfit) els.kpiProfit.textContent = `${buySign}${fmtPrice(plan.profitInBuy)} ${c.buyCurrency}`;
  if (els.kpiRoi) els.kpiRoi.textContent = `${light.emoji} ${fmtPct(plan.roiPct, true)}`;
  if (els.kpiRoiLabel) els.kpiRoiLabel.textContent = light.label;
  if (els.kpiSpend) {
    els.kpiSpend.textContent = `${fmtNum(plan.spendExact, 0)} ${bShort} → ${fmtNum(plan.revenueExact, 0)} ${sShort}`;
  }
  if (els.kpiRevenue) {
    els.kpiRevenue.textContent = `${fmtNum(plan.spendDiv, 2)} D → ${fmtNum(plan.revenueDiv, 2)} D`;
  }

  const kpiStateCls =
    light.level === "green"
      ? "is-positive"
      : light.level === "yellow" || light.level === "orange"
        ? "is-warn"
        : "is-negative";

  [els.kpiProfitCard, els.kpiRoiCard].forEach((card) => {
    if (!card) return;
    card.classList.remove("is-positive", "is-warn", "is-negative");
    card.classList.add(kpiStateCls);
  });

  // Gold estimate & comparison with player's limit (using exact integer amounts)
  const gold = estimateRoundGoldCost({
    units: plan.units,
    spendAmount: plan.spendExact,
    buyCurrency: c.buyCurrency,
    revenueAmount: plan.revenueExact,
    sellCurrency: c.sellCurrency,
    goldCosts: state.persisted.goldCosts
  });
  c.lastGold = gold;
  const goldPerDiv = plan.profitDiv > 0 ? gold.totalGold / plan.profitDiv : Infinity;
  const bankSummary = computeBankSummary(state.persisted.bank, rates, getTodayEarned().profitDiv);

  if (els.kpiGoldRound) els.kpiGoldRound.textContent = `~${fmtGold(gold.totalGold)}`;
  if (els.kpiGoldPerDiv) {
    if (Number.isFinite(goldPerDiv)) {
      const ok = goldPerDiv <= bankSummary.goldLimitPerDiv;
      els.kpiGoldPerDiv.textContent = `~${fmtGold(goldPerDiv)} / +1 Div (${ok ? "в лимите" : "выше лимита!"})`;
      els.kpiGoldCard?.classList.remove("is-positive", "is-warn", "is-negative");
      els.kpiGoldCard?.classList.add(ok ? "is-positive" : "is-warn");
    } else {
      els.kpiGoldPerDiv.textContent = "нет прибыли";
      els.kpiGoldCard?.classList.remove("is-positive", "is-warn", "is-negative");
      els.kpiGoldCard?.classList.add("is-negative");
    }
  }

  if (els.kpiUnitsSummary) {
    const modeTag = c.wallMode === "front" ? "Перед стенкой" : "В стенку";
    els.kpiUnitsSummary.textContent = `Партия: ${fmtNum(plan.units, 0)} шт. · ${c.buyCurrency} → ${c.sellCurrency} · ${modeTag}`;
  }
}

// =========================================================================
// 4. Orders Tracker (MAX_SLOTS = 10 + Daily Earnings Log)
// =========================================================================

function addCurrentPlanToOrders() {
  const c = state.calc;
  const plan = c.lastPlan;
  const be = c.lastBreakeven;
  const name = (els.calcName?.value || c.name || "").trim();
  if (!name || !plan || !plan.valid) {
    showToast("Впиши название лота (или выбери в таблице) и проверь цены.");
    return;
  }
  c.name = name;

  const effSellPrice = plan.sellOrder.effectivePricePerUnit;
  const targetStr = c.sellFmt === "cur-per-item"
    ? `1 ${c.sellCurrency} : ${formatRateInput(1 / effSellPrice)} шт`
    : `${formatRateInput(effSellPrice)} ${c.sellCurrency}/шт`;
  const beStr = be?.valid
    ? (c.sellFmt === "cur-per-item"
      ? `1 ${c.sellCurrency} : ${formatRateInput(be.unitsPerSellUnit)} шт`
      : `${formatRateInput(be.pricePerUnitInSell)} ${c.sellCurrency}/шт`)
    : "—";

  const newOrder = {
    id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    nameRu: getRuSubtitle(name, c.nameRu),
    iconUrl: safeIconUrl(c.iconUrl),
    buyCurrency: c.buyCurrency,
    sellCurrency: c.sellCurrency,
    units: plan.units,
    spendAmount: plan.spendExact,
    costInDiv: plan.spendDiv,
    targetRevenue: plan.sellOrder.receiveInt,
    breakevenText: beStr,
    targetText: targetStr,
    plannedProfitDiv: plan.profitDiv,
    status: "buying" // "buying" | "selling" | "closed"
  };

  const res = addOrderToState(state.persisted.orders, newOrder, MAX_SLOTS);
  if (!res.ok) {
    showToast(res.error);
    return;
  }

  state.persisted.orders = res.orders;
  savePersisted();
  renderOrders();
  showToast(`Добавлено в ордера: ${name} (${plan.units} шт)`);
}

function renderOrders() {
  if (!els.ordersList) return;
  const orders = state.persisted.orders;
  const activeCount = countActiveOrders(orders);
  const today = getTodayEarned();

  if (els.ordersSlotCounter) {
    els.ordersSlotCounter.textContent = `${activeCount} / ${MAX_SLOTS}`;
  }
  if (els.quickNavOrdersCount) {
    els.quickNavOrdersCount.textContent = `${activeCount}/${MAX_SLOTS}`;
  }
  if (els.ordersTodayEarned) {
    const sign = today.profitDiv >= 0 ? "+" : "";
    els.ordersTodayEarned.textContent = `Заработано сегодня: ${sign}${fmtNum(today.profitDiv, 2)} Div (${pluralizeDeals(today.count)})`;
  }

  els.ordersList.textContent = "";
  if (orders.length === 0) {
    const empty = document.createElement("div");
    empty.className = "flips-empty-card";
    empty.textContent = "Пока нет ордеров. Выбери пару в советнике или таблице и нажми «+ В мои ордера».";
    els.ordersList.appendChild(empty);
    return;
  }

  const rates = getEffectiveRates();
  const frag = document.createDocumentFragment();
  for (const ord of orders) {
    const card = document.createElement("div");
    card.className = `flips-order-card is-${ord.status || "buying"}`;

    // Top row: icon + name + route badge (icons + text) + delete button
    const top = document.createElement("div");
    top.className = "flips-order-top";

    const slot = document.createElement("span");
    slot.className = "inv-slot inv-slot-sm";
    slot.appendChild(makeImg(ord.iconUrl, ord.name));
    top.appendChild(slot);

    const titleWrap = document.createElement("div");
    titleWrap.className = "flips-order-title-wrap";

    const ordDisplayName = humanizeItemName(ord.name);
    const title = document.createElement("div");
    title.className = "flips-order-title";
    title.textContent = ordDisplayName;
    title.title = ordDisplayName;
    titleWrap.appendChild(title);

    const ordRuEl = makeRuSubEl(ordDisplayName, ord.nameRu);
    if (ordRuEl) titleWrap.appendChild(ordRuEl);

    top.appendChild(titleWrap);

    top.appendChild(makeOrderRouteBadge(ord.buyCurrency, ord.sellCurrency));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "flips-order-del";
    delBtn.textContent = "×";
    delBtn.title = "Удалить ордер";
    delBtn.addEventListener("click", () => {
      const idx = state.persisted.orders.findIndex((o) => o.id === ord.id);
      if (idx === -1) return;
      state.lastDeletedOrder = { order: { ...ord }, index: idx };
      state.persisted.orders = state.persisted.orders.filter((o) => o.id !== ord.id);
      if (state.closingOrderId === ord.id) state.closingOrderId = null;
      savePersisted();
      renderOrders();
      showToast("Ордер удалён", {
        durationMs: 5000,
        actionLabel: "Отменить",
        onAction: () => {
          const snapshot = state.lastDeletedOrder;
          if (!snapshot || !snapshot.order) return;
          if (!state.persisted.orders.some((o) => o.id === snapshot.order.id)) {
            const next = state.persisted.orders.slice();
            const insertAt = Math.min(Math.max(0, snapshot.index), next.length);
            next.splice(insertAt, 0, snapshot.order);
            state.persisted.orders = next;
            savePersisted();
            renderOrders();
          }
          state.lastDeletedOrder = null;
        }
      });
    });
    top.appendChild(delBtn);
    card.appendChild(top);

    // Info lines
    const lines = document.createElement("div");
    lines.className = "flips-order-lines num";

    const l1 = document.createElement("div");
    l1.textContent = `Взял: ${fmtNum(ord.units, 0)} шт за ${fmtPrice(ord.spendAmount)} ${ord.buyCurrency} (= ${fmtNum(ord.costInDiv, 2)} Div)`;
    lines.appendChild(l1);

    const l2 = document.createElement("div");
    l2.textContent = `В ноль: ${ord.breakevenText}`;
    lines.appendChild(l2);

    const l3 = document.createElement("div");
    const planSign = ord.plannedProfitDiv >= 0 ? "+" : "";
    l3.textContent = ord.status === "closed"
      ? `Закрыто: фактическая прибыль ${ord.actualProfitDiv >= 0 ? "+" : ""}${fmtNum(ord.actualProfitDiv, 2)} Div`
      : `Цель: ${ord.targetText} (${planSign}${fmtNum(ord.plannedProfitDiv, 2)} Div)`;
    lines.appendChild(l3);

    card.appendChild(lines);

    // Status buttons
    const actions = document.createElement("div");
    actions.className = "flips-order-actions";

    if (ord.status !== "closed") {
      const btnBuy = document.createElement("button");
      btnBuy.type = "button";
      btnBuy.className = `flips-status-btn${ord.status === "buying" ? " is-active" : ""}`;
      btnBuy.textContent = "Скупается";
      btnBuy.addEventListener("click", () => {
        if (ord.status === "buying") return;
        ord.status = "buying";
        state.closingOrderId = null;
        savePersisted();
        renderOrders();
      });

      const btnSell = document.createElement("button");
      btnSell.type = "button";
      btnSell.className = `flips-status-btn${ord.status === "selling" ? " is-active" : ""}`;
      btnSell.textContent = "На продаже";
      btnSell.addEventListener("click", () => {
        if (ord.status === "selling") return;
        ord.status = "selling";
        state.closingOrderId = null;
        savePersisted();
        renderOrders();
      });

      const btnClose = document.createElement("button");
      btnClose.type = "button";
      btnClose.className = "flips-status-btn";
      btnClose.textContent = "Закрыто (+Div)";
      btnClose.addEventListener("click", () => {
        state.closingOrderId = state.closingOrderId === ord.id ? null : ord.id;
        renderOrders();
      });

      actions.appendChild(btnBuy);
      actions.appendChild(btnSell);
      actions.appendChild(btnClose);
    } else {
      const btnReopen = document.createElement("button");
      btnReopen.type = "button";
      btnReopen.className = "flips-status-btn";
      btnReopen.textContent = "Вернуть в работу";
      btnReopen.addEventListener("click", () => {
        const res = reopenOrderInState(
          state.persisted.orders,
          ord.id,
          MAX_SLOTS,
          state.persisted.dailyLog
        );
        if (!res.ok) {
          showToast(res.error);
          return;
        }
        state.persisted.orders = res.orders;
        if (res.dailyLog) state.persisted.dailyLog = res.dailyLog;
        savePersisted();
        renderOrders();
        renderBankSummary();
        renderAdvisor();
      });
      actions.appendChild(btnReopen);
    }

    card.appendChild(actions);

    // Inline close input: "Продал за (<валюта выхода>):" with live profit preview
    if (state.closingOrderId === ord.id && ord.status !== "closed") {
      const form = document.createElement("div");
      form.className = "flips-close-inline";

      const sellCur = ord.sellCurrency || "Div";
      const lbl = document.createElement("span");
      lbl.textContent = `Продал за (${sellCur}):`;
      form.appendChild(lbl);

      const defaultRevenue = Number.isFinite(Number(ord.targetRevenue)) && Number(ord.targetRevenue) > 0
        ? Number(ord.targetRevenue)
        : (() => {
            const estDiv = (Number(ord.costInDiv) || 0) + (Number(ord.plannedProfitDiv) || 0);
            if (sellCur === "Chaos") return Math.round(estDiv * rates.chaosPerDiv);
            if (sellCur === "Ex") return Math.round(estDiv * rates.exPerDiv);
            return Math.max(1, Math.round(estDiv));
          })();

      const inp = document.createElement("input");
      inp.type = "number";
      inp.min = "0";
      inp.step = "any";
      inp.className = "field-input num";
      inp.value = formatRateInput(defaultRevenue) || "0";
      form.appendChild(inp);

      const preview = document.createElement("span");
      preview.className = "flips-close-preview num";

      const updatePreview = () => {
        const calc = computeActualProfitFromRevenue(ord, inp.value, getEffectiveRates());
        if (!calc.valid) {
          preview.textContent = "= — Div";
          preview.classList.remove("flips-val-pos", "flips-val-neg");
          return;
        }
        const sign = calc.profitDiv >= 0 ? "+" : "";
        preview.textContent = `= ${sign}${fmtNum(calc.profitDiv, 2)} Div`;
        preview.classList.toggle("flips-val-pos", calc.profitDiv >= 0);
        preview.classList.toggle("flips-val-neg", calc.profitDiv < 0);
      };
      updatePreview();
      inp.addEventListener("input", updatePreview);
      form.appendChild(preview);

      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "btn btn-primary btn-sm";
      okBtn.textContent = "ОК";
      okBtn.addEventListener("click", () => {
        const calc = computeActualProfitFromRevenue(ord, inp.value, getEffectiveRates());
        if (!calc.valid) {
          showToast("Введите положительную сумму продажи.");
          return;
        }
        const actualProfit = calc.profitDiv;
        const res = closeOrderInState(
          state.persisted.orders,
          state.persisted.dailyLog,
          ord.id,
          actualProfit,
          todayDateKey()
        );
        state.persisted.orders = res.orders;
        state.persisted.dailyLog = res.dailyLog;
        state.closingOrderId = null;
        savePersisted();
        renderOrders();
        renderBankSummary();
        renderAdvisor();
        showToast(`Сделка закрыта: ${actualProfit >= 0 ? "+" : ""}${fmtNum(actualProfit, 2)} Div`);
      });
      form.appendChild(okBtn);
      card.appendChild(form);
    }

    frag.appendChild(card);
  }
  els.ordersList.appendChild(frag);
}

// =========================================================================
// 5. Screener Table
// =========================================================================

function populateCategories(categories) {
  if (!els.category) return;
  const current = state.category;
  els.category.textContent = "";

  const allOpt = document.createElement("option");
  allOpt.value = "all";
  allOpt.textContent = "Все категории";
  els.category.appendChild(allOpt);

  if (Array.isArray(categories)) {
    for (const cat of categories) {
      if (!cat || !cat.id) continue;
      const opt = document.createElement("option");
      opt.value = cat.id;
      opt.textContent = cat.label || cat.id;
      els.category.appendChild(opt);
    }
  }
  els.category.value = current;
}

function goldBadgeInfo(intensity) {
  if (intensity === "high") return { text: "🔥 Много голды", cls: "badge badge-gold" };
  if (intensity === "medium") return { text: "Средне голды", cls: "badge" };
  return { text: "Мало голды", cls: "badge" };
}

function liquidityBadgeInfo(tier) {
  if (tier === "high") return { text: "🟢 Высокая", cls: "badge badge-emerald" };
  return { text: "🟡 Средняя", cls: "badge badge-gold" };
}

function sortLiquidPairs(pairs, sortBy) {
  const copy = pairs.slice();
  const goldRank = { high: 3, medium: 2, low: 1 };
  copy.sort((a, b) => {
    if (sortBy === "spread") {
      return (Number(b.exToDivSpreadPct) || -Infinity) - (Number(a.exToDivSpreadPct) || -Infinity);
    }
    if (sortBy === "gold") {
      const diff = (goldRank[b.goldIntensity] || 0) - (goldRank[a.goldIntensity] || 0);
      if (diff !== 0) return diff;
      return (Number(b.unitsPerDiv) || 0) - (Number(a.unitsPerDiv) || 0);
    }
    return (Number(b.exVolPerHour) || 0) - (Number(a.exVolPerHour) || 0);
  });
  return copy;
}

function createIconCell(item, isInPair) {
  const wrap = document.createElement("div");
  wrap.className = "flips-item-cell";

  const displayName = humanizeItemName(item.name || item.baseItemTypeId);
  const slot = document.createElement("span");
  slot.className = "inv-slot inv-slot-sm";
  const img = makeImg(item.iconUrl, displayName);
  slot.appendChild(img);

  const textWrap = document.createElement("div");
  textWrap.className = "flips-item-name-wrap";

  const nameRow = document.createElement("div");
  nameRow.className = "flips-item-name";

  const nameSpan = document.createElement("span");
  nameSpan.textContent = displayName;
  nameRow.appendChild(nameSpan);

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "flips-copy-btn";
  copyBtn.textContent = "Копировать";
  copyBtn.title = `Скопировать "${displayName}" для Ctrl+V в игре`;
  copyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    copyItemName(displayName);
  });
  nameRow.appendChild(copyBtn);
  textWrap.appendChild(nameRow);

  const itemRuEl = makeRuSubEl(displayName, item.nameRu);
  if (itemRuEl) textWrap.appendChild(itemRuEl);

  // Route currency icons mini-strip
  const buyCur = isInPair ? "Ex" : (item.buyCurrency || "Ex");
  const sellCur = isInPair ? "Ex" : (item.sellCurrency || "Div");
  const routeMini = document.createElement("div");
  routeMini.className = "flips-table-route-mini";
  routeMini.appendChild(makeImg(currencyIconUrl(buyCur), buyCur));
  const arr = document.createElement("span");
  arr.textContent = `${buyCur} → ${sellCur}`;
  routeMini.appendChild(arr);
  routeMini.appendChild(makeImg(currencyIconUrl(sellCur), sellCur));
  textWrap.appendChild(routeMini);

  wrap.appendChild(slot);
  wrap.appendChild(textWrap);
  return wrap;
}

function createStackedCell(primaryText, subText, primaryClass = "flips-cell-primary", thirdText = "") {
  const td = document.createElement("td");
  td.className = "num";
  const p = document.createElement("div");
  p.className = primaryClass;
  p.textContent = primaryText;
  td.appendChild(p);
  if (subText) {
    const s = document.createElement("div");
    s.className = "flips-cell-sub";
    s.textContent = subText;
    td.appendChild(s);
  }
  if (thirdText) {
    const t = document.createElement("div");
    t.className = "flips-cell-units";
    t.textContent = thirdText;
    td.appendChild(t);
  }
  return td;
}

function createTurnoverCell(item, isInPair) {
  const td = document.createElement("td");
  td.className = "num flips-col-turnover";
  td.setAttribute("data-label", "Оборот / час");

  const uph = narrowUnitsPerHour(item);
  const upm = computeTurnoverPerMinute(uph);
  const legs = computeLegTurnovers(item);

  const itemsLine = document.createElement("div");
  itemsLine.className = "flips-turn-items";
  itemsLine.textContent = uph > 0 ? `Товар: ${fmtVol(uph)} шт/ч` : "Товар: — шт/ч";
  td.appendChild(itemsLine);

  if (upm.unitsPerMin > 0) {
    const rateLine = document.createElement("div");
    rateLine.className = "flips-turn-rate";
    rateLine.textContent = upm.label;
    td.appendChild(rateLine);
  }

  const legsWrap = document.createElement("div");
  legsWrap.className = "flips-turn-legs";

  const addLegLine = (prefix, vol, cur, isNarrow) => {
    const row = document.createElement("div");
    row.className = "flips-turn-leg";
    row.textContent = `${prefix}: ${fmtVol(vol)} ${cur}/ч`;
    if (isNarrow) {
      const narrow = document.createElement("span");
      narrow.className = "flips-turn-narrow";
      narrow.textContent = " (узкое)";
      row.appendChild(narrow);
    }
    legsWrap.appendChild(row);
  };

  if (isInPair) {
    addLegLine("Ex", item.exVolPerHour, "Ex", legs.bottleneckLeg === "buy");
    addLegLine("Div", item.divVolPerHour, "Div", legs.bottleneckLeg === "sell");
  } else {
    addLegLine("Покупка", item.buyVolPerHour, item.buyCurrency || "", legs.bottleneckLeg === "buy");
    addLegLine("Продажа", item.sellVolPerHour, item.sellCurrency || "", legs.bottleneckLeg === "sell");
  }

  td.appendChild(legsWrap);
  return td;
}

function renderTable() {
  if (!els.tbody) return;
  if (!state.data) {
    els.tbody.textContent = "";
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.className = "flips-empty-cell";
    td.colSpan = 8;
    td.textContent = "Нет загруженных данных.";
    tr.appendChild(td);
    els.tbody.appendChild(tr);
    return;
  }

  const isInPair = state.activeRoute === "in-pair-ex";

  if (els.thBuyLabel) els.thBuyLabel.textContent = isInPair ? "Цена в Ex (ср. цена)" : "Покупка (ср. цена)";
  if (els.thSellLabel) els.thSellLabel.textContent = isInPair ? "Цена в Div (ср. цена)" : "Продажа (ср. цена)";
  if (els.thSpreadLabel) {
    els.thSpreadLabel.textContent = isInPair ? "Спред Ex → Div" : "Спред (запас %)";
  }

  let rows;
  if (isInPair) {
    const filtered = filterLiquidPairs(state.data.liquidExPairs || [], {
      category: state.category,
      liquidity: state.highLiquidityOnly ? "high" : "all",
      goldOnly: state.goldOnly,
      search: state.search
    });
    rows = sortLiquidPairs(filtered, state.sortBy);
  } else {
    const filtered = filterFlips(state.data.flips || [], {
      route: state.activeRoute,
      category: state.category,
      liquidity: state.highLiquidityOnly ? "high" : "all",
      goldOnly: state.goldOnly,
      search: state.search
    });
    rows = sortFlips(filtered, state.sortBy);
  }

  if (els.count) {
    els.count.textContent = `Найдено пар: ${fmtNum(rows.length, 0)}`;
  }

  els.tbody.textContent = "";
  if (rows.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.className = "flips-empty-cell";
    td.colSpan = 8;
    td.textContent = "По текущим фильтрам пар не найдено. Попробуй ослабить фильтры или сменить вкладку маршрута.";
    tr.appendChild(td);
    els.tbody.appendChild(tr);
    return;
  }

  const frag = document.createDocumentFragment();

  for (const item of rows) {
    const rowKey = isInPair ? `in-pair-ex:${item.baseItemTypeId}` : item.id;
    const tr = document.createElement("tr");
    if (state.selectedKey === rowKey) tr.classList.add("is-selected");

    tr.addEventListener("click", () => {
      loadItemIntoCalculator(item, isInPair);
      els.calculator?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    // 1. Item + Icon + Copy + Route Currency Icons
    const tdItem = document.createElement("td");
    tdItem.className = "flips-col-item";
    tdItem.appendChild(createIconCell(item, isInPair));
    tr.appendChild(tdItem);

    // 2. Category
    const tdCat = document.createElement("td");
    tdCat.className = "flips-col-cat";
    tdCat.setAttribute("data-label", "Категория");
    const catBadge = document.createElement("span");
    catBadge.className = "badge";
    catBadge.textContent = item.categoryLabel || item.category || "—";
    tdCat.appendChild(catBadge);
    tr.appendChild(tdCat);

    // 3. Buy Price
    const buyVal = isInPair ? item.exVwap : item.buyVwap;
    const buyCur = isInPair ? "Ex" : (item.buyCurrency || "");
    const tdBuy = createStackedCell(`${fmtPrice(buyVal)} ${buyCur}`.trim(), "");
    tdBuy.classList.add("flips-col-buy");
    tdBuy.setAttribute("data-label", isInPair ? "Цена в Ex" : "Покупка (ср.)");
    tr.appendChild(tdBuy);

    // 4. Sell Price + unitsPerDiv
    const sellVal = isInPair ? item.divVwap : item.sellVwap;
    const sellCur = isInPair ? "Div" : (item.sellCurrency || "");
    const unitsSub = Number.isFinite(item.unitsPerDiv) && item.unitsPerDiv > 0
      ? `≈ ${fmtNum(item.unitsPerDiv, 1)} шт = 1 Div`
      : "";
    const tdSell = createStackedCell(`${fmtPrice(sellVal)} ${sellCur}`.trim(), unitsSub);
    tdSell.classList.add("flips-col-sell");
    tdSell.setAttribute("data-label", isInPair ? "Цена в Div" : "Продажа (ср.)");
    tr.appendChild(tdSell);

    // 5. Spread
    let tdSpread;
    if (isInPair) {
      const sp = Number(item.exToDivSpreadPct);
      const negCls = Number.isFinite(sp) && sp < 0 ? " is-neg" : "";
      tdSpread = createStackedCell(fmtPct(sp, true), "проверь стакан Alt", `flips-spread-main${negCls}`);
    } else {
      const cons = Number(item.conservativeSpreadPct);
      const vwap = Number(item.spreadPct);
      const negCls = Number.isFinite(cons) && cons < 0 ? " is-neg" : "";
      tdSpread = createStackedCell(
        `~${fmtPct(cons, true)}`,
        `по ср. цене: ${fmtPct(vwap, true)}`,
        `flips-spread-main${negCls}`
      );
    }
    tdSpread.classList.add("flips-col-spread");
    tdSpread.setAttribute("data-label", "Спред");
    tr.appendChild(tdSpread);

    // 6. Hourly turnover: clearly split item units (шт/ч) vs currency legs
    tr.appendChild(createTurnoverCell(item, isInPair));

    // 7. Liquidity & Gold Intensity
    const tdStatus = document.createElement("td");
    tdStatus.className = "flips-col-status";
    tdStatus.setAttribute("data-label", "Ликвидность / Голда");
    const stack = document.createElement("div");
    stack.className = "flips-badges-stack";
    const liq = liquidityBadgeInfo(item.liquidityTier);
    const liqEl = document.createElement("span");
    liqEl.className = liq.cls;
    liqEl.textContent = liq.text;
    const gold = goldBadgeInfo(item.goldIntensity);
    const goldEl = document.createElement("span");
    goldEl.className = gold.cls;
    goldEl.textContent = gold.text;
    stack.appendChild(liqEl);
    stack.appendChild(goldEl);
    tdStatus.appendChild(stack);
    tr.appendChild(tdStatus);

    // 8. Action button
    const tdAct = document.createElement("td");
    tdAct.className = "flips-col-action";
    const calcBtn = document.createElement("button");
    calcBtn.type = "button";
    calcBtn.className = "btn btn-sm";
    calcBtn.textContent = "В калькулятор";
    calcBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      loadItemIntoCalculator(item, isInPair);
      els.calculator?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    tdAct.appendChild(calcBtn);
    tr.appendChild(tdAct);

    frag.appendChild(tr);
  }

  els.tbody.appendChild(frag);
}

// =========================================================================
// Data Loading & Event Binding
// =========================================================================

async function loadData() {
  if (els.errorBox) els.errorBox.hidden = true;
  if (els.tbody) {
    els.tbody.textContent = "";
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.className = "flips-empty-cell";
    td.colSpan = 8;
    td.textContent = "Загрузка снимка GGG CDN...";
    tr.appendChild(td);
    els.tbody.appendChild(tr);
  }

  try {
    const res = await fetch(DATA_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    state.data = json;
    renderMetaAndRates(json);
    hydrateBankInputs();
    renderBankSummary();
    renderAdvisor();
    populateCategories(json.categories || []);

    const initialList = sortFlips(
      filterFlips(json.flips || [], { route: state.activeRoute }),
      state.sortBy
    );
    if (initialList.length > 0) {
      loadItemIntoCalculator(initialList[0], false);
    } else if (Array.isArray(json.liquidExPairs) && json.liquidExPairs.length > 0) {
      loadItemIntoCalculator(json.liquidExPairs[0], true);
    } else {
      renderTable();
    }
  } catch (err) {
    state.data = null;
    if (els.errorBox) els.errorBox.hidden = false;
    if (els.errorText) {
      els.errorText.textContent = `Ошибка загрузки ./data/gold-flips.json (${err?.message || "сеть недоступна"}). Попробуй обновить позже.`;
    }
    if (els.freshnessBadge) els.freshnessBadge.textContent = "Снимок GGG CDN · ошибка загрузки";
    if (els.count) els.count.textContent = "Нет данных";
    renderAdvisor();
    renderTable();
  }
}

function onBankOrSettingsChange() {
  const p = state.persisted;
  const chaosVal = parseDecimalField(els.bankChaos?.value);
  const divVal = parseDecimalField(els.bankDiv?.value);
  const exVal = parseDecimalField(els.bankEx?.value);
  const goldVal = parseDecimalField(els.bankGold?.value);
  const targetVal = parseDecimalField(els.bankTarget?.value);

  p.bank.chaos = Number.isFinite(chaosVal) && chaosVal >= 0 ? chaosVal : 0;
  p.bank.div = Number.isFinite(divVal) && divVal >= 0 ? divVal : 0;
  p.bank.ex = Number.isFinite(exVal) && exVal >= 0 ? exVal : 0;
  p.bank.goldMln = Number.isFinite(goldVal) && goldVal >= 0 ? goldVal : 0;
  p.bank.targetDiv = Number.isFinite(targetVal) && targetVal >= 1 ? targetVal : 1;

  const ovChaos = parseDecimalField(els.overrideChaosPerDiv?.value);
  const ovEx = parseDecimalField(els.overrideExPerDiv?.value);
  p.rateOverrides.chaosPerDiv = Number.isFinite(ovChaos) && ovChaos > 0 ? ovChaos : null;
  p.rateOverrides.exPerDiv = Number.isFinite(ovEx) && ovEx > 0 ? ovEx : null;

  p.goldCosts.Ex = pickNonNegFinite(els.goldCostEx?.value, 0);
  p.goldCosts.Chaos = pickNonNegFinite(els.goldCostChaos?.value, 0);
  p.goldCosts.Div = pickNonNegFinite(els.goldCostDiv?.value, 0);
  p.goldCosts.item = pickNonNegFinite(els.goldCostItem?.value, 0);

  savePersisted();
  renderBankSummary();
  renderAdvisor();
  recalculateAndRenderKPIs();
}

function bindEvents() {
  // Bank & settings inputs: save on both input and change
  [
    els.bankChaos,
    els.bankDiv,
    els.bankEx,
    els.bankGold,
    els.bankTarget,
    els.overrideChaosPerDiv,
    els.overrideExPerDiv,
    els.goldCostEx,
    els.goldCostChaos,
    els.goldCostDiv,
    els.goldCostItem
  ].forEach((input) => {
    input?.addEventListener("input", onBankOrSettingsChange);
    input?.addEventListener("change", onBankOrSettingsChange);
  });

  window.addEventListener("pagehide", savePersisted);
  window.addEventListener("pageshow", () => {
    state.persisted = loadPersisted();
    hydrateBankInputs();
    renderBankSummary();
  });

  // Strategy buttons (early return on active)
  document.querySelectorAll(".flips-strategy-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const strat = btn.getAttribute("data-strategy");
      if (!strat || strat === state.persisted.strategy) return;
      state.persisted.strategy = strat;
      document.querySelectorAll(".flips-strategy-btn").forEach((b) => {
        b.classList.toggle("is-active", b.getAttribute("data-strategy") === strat);
      });
      savePersisted();
      renderAdvisor();
    });
  });

  // Quick bank consolidation buttons ("Всё в Div" / "Всё в Chaos")
  const handleBankConvert = (targetCurrency) => {
    const rates = getEffectiveRates();
    state.persisted.bank = consolidateBankToCurrency(state.persisted.bank, rates, targetCurrency);
    hydrateBankInputs();
    savePersisted();
    renderBankSummary();
    renderAdvisor();
    recalculateAndRenderKPIs();
    if (targetCurrency === "div") {
      showToast(`Весь банк переведён в ${fmtNum(state.persisted.bank.div, 1)} Div (Chaos и Ex обнулены).`);
    } else {
      showToast(`Весь банк переведён в ${fmtNum(state.persisted.bank.chaos, 0)} Chaos (Div и Ex обнулены).`);
    }
  };
  els.bankConvertDivBtn?.addEventListener("click", () => handleBankConvert("div"));
  els.bankConvertChaosBtn?.addEventListener("click", () => handleBankConvert("chaos"));

  // Reset rate overrides & gold costs to GGG snapshot defaults
  els.resetRatesBtn?.addEventListener("click", () => {
    state.persisted.rateOverrides = { chaosPerDiv: null, exPerDiv: null };
    state.persisted.goldCosts = { ...DEFAULT_GOLD_COSTS };
    hydrateBankInputs();
    savePersisted();
    renderBankSummary();
    renderAdvisor();
    recalculateAndRenderKPIs();
    showToast("Курсы и ставки голды сброшены к снимку GGG.");
  });

  // Route tabs (early return on active)
  document.querySelectorAll(".flips-route-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const route = btn.getAttribute("data-route");
      if (!route || route === state.activeRoute) return;
      state.activeRoute = route;
      document.querySelectorAll(".flips-route-tab").forEach((b) => {
        const active = b.getAttribute("data-route") === route;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      renderTable();
    });
  });

  // Filters
  els.search?.addEventListener("input", () => {
    state.search = els.search.value;
    renderTable();
  });
  els.category?.addEventListener("change", () => {
    state.category = els.category.value;
    renderTable();
  });
  els.sort?.addEventListener("change", () => {
    state.sortBy = els.sort.value;
    renderTable();
  });
  els.goldOnly?.addEventListener("change", () => {
    state.goldOnly = Boolean(els.goldOnly.checked);
    renderTable();
  });
  els.highLiq?.addEventListener("change", () => {
    state.highLiquidityOnly = Boolean(els.highLiq.checked);
    renderTable();
  });
  els.resetBtn?.addEventListener("click", () => {
    state.category = "all";
    state.sortBy = "score";
    state.goldOnly = false;
    state.highLiquidityOnly = false;
    state.search = "";
    if (els.search) els.search.value = "";
    if (els.category) els.category.value = "all";
    if (els.sort) els.sort.value = "score";
    if (els.goldOnly) els.goldOnly.checked = false;
    if (els.highLiq) els.highLiq.checked = false;
    renderTable();
  });

  // Editable item name in calculator header
  els.calcName?.addEventListener("input", () => {
    state.calc.name = els.calcName.value.trim();
    state.calc.nameRu = lookupKnownRuName(state.calc.name);
    if (els.calcNameRu) {
      els.calcNameRu.textContent = state.calc.nameRu;
      els.calcNameRu.hidden = !state.calc.nameRu;
    }
    if (els.calcCopyBtn) els.calcCopyBtn.hidden = !state.calc.name;
  });

  // 5 compact route buttons in calculator header (early return on active)
  document.querySelectorAll(".flips-calc-route-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const route = btn.getAttribute("data-calc-route");
      if (!route || route === state.calc.route) return;
      applyCalcRoute(route);
    });
  });

  // Dense wall position switch + clickable comparison cards
  [els.wallModeFront, els.wallModeInwall, els.wallCardFront, els.wallCardInwall].forEach((btn) => {
    btn?.addEventListener("click", () => {
      const mode = btn.getAttribute("data-wall-mode");
      if (!mode) return;
      setWallMode(mode);
    });
  });

  // Step 1 format toggle (early return on active; real switch converts rate 1/x via formatRateInput)
  [els.buyFmtItemPerCur, els.buyFmtCurPerItem].forEach((btn) => {
    btn?.addEventListener("click", () => {
      const nextFmt = btn.getAttribute("data-buy-fmt");
      if (!nextFmt || nextFmt === state.calc.buyFmt) return;
      const curPricePerUnit = getBuyPricePerUnitFromInput();
      state.calc.buyFmt = nextFmt;
      state.calc.sellOverridePair = null;
      updateFormatButtonsUI();
      if (Number.isFinite(curPricePerUnit) && curPricePerUnit > 0) {
        setBuyInputFromPricePerUnit(curPricePerUnit);
      }
      syncCalculatorUI(false);
    });
  });

  // Step 2 format toggle (early return on active; real switch converts rate 1/x via formatRateInput)
  [els.sellFmtCurPerItem, els.sellFmtItemPerCur].forEach((btn) => {
    btn?.addEventListener("click", () => {
      const nextFmt = btn.getAttribute("data-sell-fmt");
      if (!nextFmt || nextFmt === state.calc.sellFmt) return;
      const curPricePerUnit = getSellPricePerUnitFromInput();
      state.calc.sellFmt = nextFmt;
      state.calc.sellOverridePair = null;
      updateFormatButtonsUI();
      if (Number.isFinite(curPricePerUnit) && curPricePerUnit > 0) {
        setSellInputFromPricePerUnit(curPricePerUnit);
      }
      syncCalculatorUI(false);
    });
  });

  // +1% ahead of wall button
  els.calcBuyBumpBtn?.addEventListener("click", () => {
    const raw = Number(els.calcBuyPrice?.value);
    if (!Number.isFinite(raw) || raw <= 0) return;
    state.calc.sellOverridePair = null;
    const bumped = bumpBuyPrice(raw, state.calc.buyFmt, 1);
    if (els.calcBuyPrice) els.calcBuyPrice.value = formatRateInput(bumped);
    syncBudgetFromUnits();
    recalculateAndRenderKPIs();
  });

  // Two-way sync Units <-> Budget + live prices
  els.calcUnits?.addEventListener("input", () => {
    state.calc.sellOverridePair = null;
    syncBudgetFromUnits();
    recalculateAndRenderKPIs();
  });
  els.calcBudget?.addEventListener("input", () => {
    state.calc.sellOverridePair = null;
    syncUnitsFromBudget();
    recalculateAndRenderKPIs();
  });
  els.calcBuyPrice?.addEventListener("input", () => {
    state.calc.sellOverridePair = null;
    syncBudgetFromUnits();
    recalculateAndRenderKPIs();
  });
  els.calcSellPrice?.addEventListener("input", () => {
    state.calc.sellOverridePair = null;
    recalculateAndRenderKPIs();
  });

  els.calcCopyBtn?.addEventListener("click", () => copyItemName(state.calc.name));
  els.calcAddOrderBtn?.addEventListener("click", addCurrentPlanToOrders);

  // Orders toolbar
  els.ordersClearClosedBtn?.addEventListener("click", () => {
    state.persisted.orders = clearClosedOrders(state.persisted.orders);
    savePersisted();
    renderOrders();
    showToast("Закрытые ордера очищены (заработанное за сегодня сохранено).");
  });

  els.ordersResetDayBtn?.addEventListener("click", () => {
    delete state.persisted.dailyLog[todayDateKey()];
    savePersisted();
    renderOrders();
    renderBankSummary();
    renderAdvisor();
    showToast("Счётчик заработка за сегодня сброшен.");
  });

  els.retryBtn?.addEventListener("click", loadData);
}

function cacheElements() {
  els.freshnessBadge = $("flips-freshness-badge");
  els.quickNavOrdersCount = $("quick-nav-orders-count");
  els.quickNavPairsCount = $("quick-nav-pairs-count");
  els.rateExPerDiv = $("rate-ex-per-div");
  els.rateDivExVol = $("rate-div-ex-vol");
  els.rateChaosPerDiv = $("rate-chaos-per-div");
  els.rateDivChaosVol = $("rate-div-chaos-vol");
  els.rateExPerChaos = $("rate-ex-per-chaos");
  els.rateChaosExVol = $("rate-chaos-ex-vol");
  els.rateTrianglePct = $("rate-triangle-pct");
  els.rateTriangleRev = $("rate-triangle-rev");

  els.bankChaos = $("bank-chaos");
  els.bankDiv = $("bank-div");
  els.bankEx = $("bank-ex");
  els.bankGold = $("bank-gold");
  els.bankTarget = $("bank-target");
  els.bankConvertDivBtn = $("bank-convert-div-btn");
  els.bankConvertChaosBtn = $("bank-convert-chaos-btn");
  els.overrideChaosPerDiv = $("override-chaos-per-div");
  els.overrideExPerDiv = $("override-ex-per-div");
  els.goldCostEx = $("gold-cost-ex");
  els.goldCostChaos = $("gold-cost-chaos");
  els.goldCostDiv = $("gold-cost-div");
  els.goldCostItem = $("gold-cost-item");
  els.resetRatesBtn = $("reset-rates-btn");
  els.bankTotalDiv = $("bank-total-div");
  els.bankTotalEquiv = $("bank-total-equiv");
  els.bankRemainingDiv = $("bank-remaining-div");
  els.bankGoldLimit = $("bank-gold-limit");
  els.bankProgressBar = $("bank-progress-bar");
  els.bankProgressPct = $("bank-progress-pct");

  els.contourChaosCard = $("contour-chaos-card");
  els.contourChaosDivhr = $("contour-chaos-divhr");
  els.contourChaosSpread = $("contour-chaos-spread");
  els.contourChaosGold = $("contour-chaos-gold");
  els.contourExCard = $("contour-ex-card");
  els.contourExDivhr = $("contour-ex-divhr");
  els.contourExSpread = $("contour-ex-spread");
  els.contourExGold = $("contour-ex-gold");
  els.advisorVerdict = $("advisor-verdict");
  els.advisorVerdictHeadline = $("advisor-verdict-headline");
  els.advisorVerdictDetail = $("advisor-verdict-detail");
  els.advisorPrepPanel = $("advisor-prep-panel");
  els.advisorSlotsGrid = $("advisor-slots-grid");

  els.errorBox = $("flips-error");
  els.errorText = $("flips-error-text");
  els.retryBtn = $("flips-retry-btn");

  els.calculator = $("flips-calculator");
  els.calcIcon = $("calc-item-icon");
  els.calcName = $("calc-item-name");
  els.calcNameRu = $("calc-item-name-ru");
  els.calcCopyBtn = $("calc-copy-btn");
  els.calcMeta = $("calc-item-meta");
  els.calcMarketTurnover = $("calc-market-turnover");
  els.calcMarketUpm = $("calc-market-upm");
  els.calcMarketFill = $("calc-market-fill");
  els.calcMarketLegs = $("calc-market-legs");
  els.calcQtyPresets = $("calc-qty-presets");
  els.calcMarketShareBadge = $("calc-market-share-badge");

  els.wallModeFront = $("wall-mode-front");
  els.wallModeInwall = $("wall-mode-inwall");
  els.wallCardFront = $("wall-card-front");
  els.wallCardInwall = $("wall-card-inwall");
  els.wallFrontProfit = $("wall-front-profit");
  els.wallFrontOrders = $("wall-front-orders");
  els.wallInwallProfit = $("wall-inwall-profit");
  els.wallInwallOrders = $("wall-inwall-orders");
  els.wallCompareVerdict = $("wall-compare-verdict");

  els.calcStep1CurLabel = $("calc-step1-cur-label");
  els.calcStep2CurLabel = $("calc-step2-cur-label");
  els.buyFmtItemPerCur = $("buy-fmt-item-per-cur");
  els.buyFmtCurPerItem = $("buy-fmt-cur-per-item");
  els.sellFmtCurPerItem = $("sell-fmt-cur-per-item");
  els.sellFmtItemPerCur = $("sell-fmt-item-per-cur");
  els.calcBuyPriceLabel = $("calc-buy-price-label");
  els.calcSellPriceLabel = $("calc-sell-price-label");
  els.calcBuyPrice = $("calc-buy-price");
  els.calcBuyBumpBtn = $("calc-buy-bump-btn");
  els.calcBuyHint = $("calc-buy-hint");
  els.calcBuyMirror = $("calc-buy-mirror");
  els.calcBuyInvertHint = $("calc-buy-invert-hint");
  els.calcUnits = $("calc-units");
  els.calcBudget = $("calc-budget");
  els.calcBudgetUnit = $("calc-budget-unit");
  els.calcBuyWholeText = $("calc-buy-whole-text");
  els.calcBreakevenText = $("calc-breakeven-text");
  els.calcSellPrice = $("calc-sell-price");
  els.calcSellHint = $("calc-sell-hint");
  els.calcSellMirror = $("calc-sell-mirror");
  els.calcSellInvertHint = $("calc-sell-invert-hint");
  els.calcSellWholeText = $("calc-sell-whole-text");
  els.calcSellAltPairs = $("calc-sell-alt-pairs");

  els.kpiProfitCard = $("kpi-profit-card");
  els.kpiProfitDiv = $("kpi-profit-div");
  els.kpiProfit = $("kpi-profit");
  els.kpiRoiCard = $("kpi-roi-card");
  els.kpiRoi = $("kpi-roi");
  els.kpiRoiLabel = $("kpi-roi-label");
  els.kpiSpend = $("kpi-spend");
  els.kpiRevenue = $("kpi-revenue");
  els.kpiGoldCard = $("kpi-gold-card");
  els.kpiGoldRound = $("kpi-gold-round");
  els.kpiGoldPerDiv = $("kpi-gold-per-div");
  els.kpiUnitsSummary = $("kpi-units-summary");
  els.calcAddOrderBtn = $("calc-add-order-btn");

  els.ordersSlotCounter = $("orders-slot-counter");
  els.ordersTodayEarned = $("orders-today-earned");
  els.ordersClearClosedBtn = $("orders-clear-closed-btn");
  els.ordersResetDayBtn = $("orders-reset-day-btn");
  els.ordersList = $("orders-list");

  els.search = $("flips-search");
  els.category = $("flips-category");
  els.sort = $("flips-sort");
  els.goldOnly = $("flips-gold-only");
  els.highLiq = $("flips-high-liq");
  els.count = $("flips-count");
  els.resetBtn = $("flips-reset-btn");

  els.thBuyCol = $("th-buy-col");
  els.thSellCol = $("th-sell-col");
  els.thSpreadCol = $("th-spread-col");
  els.thBuyLabel = $("th-buy-label");
  els.thSellLabel = $("th-sell-label");
  els.thSpreadLabel = $("th-spread-label");
  els.tbody = $("flips-tbody");
  els.copyToast = $("copy-toast");
}

function init() {
  cacheElements();
  hydrateBankInputs();
  renderBankSummary();
  renderOrders();
  bindEvents();
  loadData();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
