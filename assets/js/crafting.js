/* Interactive Crafting Tabs, Live EV Calculator (from data/crafting.json), and Poster Lightbox */
(function () {
  "use strict";

  let craftingData = null;
  let currentRecipeId = "gloves";
  let currentMarket = "base";
  let activeNonPresetTab = null;

  const NON_PRESET_TAB_LABELS = {
    mace: "5. 2H Булава ilvl 82",
    meta: "6. Хай-энд мета",
    day20: "7. Ниши Дня 20+",
  };

  function fmtDiv(val, withSign) {
    const sign = withSign && val > 0 ? "+" : "";
    return sign + val.toFixed(2) + " Div";
  }

  function fmtPct(val, withSign) {
    const sign = withSign && val > 0 ? "+" : "";
    return sign + val.toFixed(1) + "%";
  }

  function getBucketMultiplier(bucket, market) {
    if (bucket.kind === "mid") return market.midMult;
    if (bucket.kind === "brick") return 1.0;
    return market.goodMult;
  }

  /**
   * Survival function P(Erlang(k, meanSingle) > x) for sum of k i.i.d. Exp(1/meanSingle).
   * Used for exact 10-attempt Chaos spam cost convolution on Solar Amulet.
   */
  function erlangSurvival(x, k, meanSingle) {
    if (x <= 0) return 1.0;
    if (!Number.isFinite(meanSingle) || meanSingle <= 0) return 0.0;
    const z = x / meanSingle;
    let term = Math.exp(-z);
    let sum = term;
    for (let j = 1; j < k; j++) {
      term *= z / j;
      sum += term;
    }
    return Math.min(1.0, Math.max(0.0, sum));
  }

  /**
   * Exact discrete convolution (DP on 0.1 Div grid) for P(sum_{k=1..nAttempts} net_k < 0).
   * - For fixed-cost recipes (gloves/boots/rings): exact 10-step DP over (prob, effPrice - totalCost).
   * - For stochastic Chaos-spam recipes (amulets with chaosSpamModel): exact 10-step DP over
   *   (prob, effPrice - basePrice - finishCost) convolved analytically with Erlang(10, meanChaosCostDiv).
   */
  function computePLoss10(recipe, market, basePrice, nAttempts) {
    const kAttempts = nAttempts || 10;
    const safeBase = Math.max(0, Number.isFinite(basePrice) ? basePrice : recipe.defaultBasePrice);
    const totalCost = safeBase + recipe.craftCurrencyCost;
    const chaosModel = recipe.chaosSpamModel && recipe.chaosSpamModel.meanChaosCostDiv > 0
      ? recipe.chaosSpamModel
      : null;

    const stepOutcomes = recipe.buckets.map(function (b) {
      const mult = getBucketMultiplier(b, market);
      const effPrice = b.basePrice * mult;
      const fixedNet = chaosModel
        ? effPrice - safeBase - (typeof b.finishCost === "number" ? b.finishCost : 0)
        : effPrice - totalCost;
      return {
        prob: b.prob,
        ticks: Math.round(fixedNet * 10),
      };
    });

    let dist = new Map();
    dist.set(0, 1.0);

    for (let step = 0; step < kAttempts; step++) {
      const next = new Map();
      dist.forEach(function (pSum, sumTicks) {
        for (let i = 0; i < stepOutcomes.length; i++) {
          const o = stepOutcomes[i];
          const nextKey = sumTicks + o.ticks;
          next.set(nextKey, (next.get(nextKey) || 0) + pSum * o.prob);
        }
      });
      dist = next;
    }

    let pLoss = 0.0;
    if (chaosModel) {
      const meanChaos = chaosModel.meanChaosCostDiv;
      dist.forEach(function (p, sumTicks) {
        pLoss += p * erlangSurvival(sumTicks / 10.0, kAttempts, meanChaos);
      });
    } else {
      dist.forEach(function (p, sumTicks) {
        if (sumTicks < 0) pLoss += p;
      });
    }

    return Math.min(100.0, Math.max(0.0, pLoss * 100.0));
  }

  /**
   * Deterministic Mulberry32 PRNG for reproducible P90 max-drawdown bankroll estimation.
   */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Deterministic P90 max-drawdown recommended bankroll over N=10 attempts.
   * Mirrors poe2_yt_ev_v2.py simulate_bankroll_series():
   *   cum_dip = cum_before - cost_k
   *   running_peak = max(0, cum_before)
   *   drawdown = running_peak - cum_dip
   *   recBank = ceil(P90(max_k drawdown))
   * Scales smoothly and monotonically with basePrice in BOTH directions (up and down).
   */
  function computeRecommendedBankroll(recipe, market, basePrice, nAttempts) {
    const kAttempts = nAttempts || 10;
    const nSeries = 2000;
    const safeBase = Math.max(0, Number.isFinite(basePrice) ? basePrice : recipe.defaultBasePrice);
    const fixedTotalCost = safeBase + recipe.craftCurrencyCost;
    const chaosModel = recipe.chaosSpamModel && recipe.chaosSpamModel.meanChaosCostDiv > 0
      ? recipe.chaosSpamModel
      : null;

    const cdf = [];
    let acc = 0.0;
    const outcomes = recipe.buckets.map(function (b) {
      acc += b.prob;
      cdf.push(acc);
      return {
        rev: b.basePrice * getBucketMultiplier(b, market),
        finishCost: typeof b.finishCost === "number" ? b.finishCost : 0,
      };
    });
    if (cdf.length > 0) cdf[cdf.length - 1] = 1.0;

    const rand = mulberry32(42);
    const maxDDs = new Float64Array(nSeries);

    for (let s = 0; s < nSeries; s++) {
      let cumBefore = 0.0;
      let runningPeak = 0.0;
      let maxDD = 0.0;

      for (let k = 0; k < kAttempts; k++) {
        const u = rand();
        let idx = 0;
        while (idx < cdf.length - 1 && u > cdf[idx]) {
          idx++;
        }
        const o = outcomes[idx];
        let cost = fixedTotalCost;
        if (chaosModel) {
          // Exact continuous equivalent of Geometric(p_5) * p_chaos
          const uExp = Math.max(1e-12, 1.0 - rand());
          const chaosCost = -Math.log(uExp) * chaosModel.meanChaosCostDiv;
          cost = safeBase + o.finishCost + chaosCost;
        }

        if (cumBefore > runningPeak) runningPeak = cumBefore;
        const cumDip = cumBefore - cost;
        const dd = runningPeak - cumDip;
        if (dd > maxDD) maxDD = dd;

        cumBefore += (o.rev - cost);
      }
      maxDDs[s] = maxDD;
    }

    maxDDs.sort();
    const p90Idx = Math.min(nSeries - 1, Math.floor(0.90 * (nSeries - 1)));
    const p90 = maxDDs[p90Idx];
    return Math.max(1, Math.ceil(Number.isFinite(p90) ? p90 : fixedTotalCost));
  }

  function computeEVSnapshot(recipe, market, basePrice) {
    const safeBase = Math.max(0, Number.isFinite(basePrice) ? basePrice : recipe.defaultBasePrice);
    const totalCost = safeBase + recipe.craftCurrencyCost;

    let evRevenue = 0;
    const computedBuckets = recipe.buckets.map(function (b) {
      const effPrice = b.basePrice * getBucketMultiplier(b, market);
      evRevenue += b.prob * effPrice;
      return {
        key: b.key,
        label: b.label,
        prob: b.prob,
        effPrice: effPrice,
      };
    });

    const evProfit = evRevenue - totalCost;
    const roiPct = totalCost > 0 ? (evProfit / totalCost) * 100 : 0;
    const breakevenBase = Math.max(0, evRevenue - recipe.craftCurrencyCost);
    const pLoss10 = computePLoss10(recipe, market, safeBase, 10);
    const recBank = computeRecommendedBankroll(recipe, market, safeBase, 10);

    return {
      basePrice: safeBase,
      totalCost: totalCost,
      evRevenue: evRevenue,
      evProfit: evProfit,
      roiPct: roiPct,
      breakevenBase: breakevenBase,
      pLoss10: pLoss10,
      recBank: recBank,
      computedBuckets: computedBuckets,
    };
  }

  function updateTabContextNote() {
    if (typeof document === "undefined" || !craftingData) return;
    const noteAnchor = document.getElementById("ev-currency-note");
    if (!noteAnchor || !noteAnchor.parentNode) return;

    let ctxEl = document.getElementById("ev-tab-context-note");
    if (!activeNonPresetTab) {
      if (ctxEl) ctxEl.style.display = "none";
      return;
    }

    if (!ctxEl) {
      ctxEl = document.createElement("div");
      ctxEl.id = "ev-tab-context-note";
      ctxEl.setAttribute("role", "status");
      ctxEl.style.cssText =
        "font-size:12.5px;line-height:1.45;padding:8px 12px;margin-bottom:12px;" +
        "border-radius:8px;border:1px solid rgba(180,130,60,0.45);" +
        "background:rgba(180,130,60,0.10);color:var(--ink);";
      noteAnchor.parentNode.insertBefore(ctxEl, noteAnchor);
    }

    const tabLabel = NON_PRESET_TAB_LABELS[activeNonPresetTab] || activeNonPresetTab;
    const recipe = craftingData.recipes[currentRecipeId];
    const recipeName = recipe ? recipe.name : currentRecipeId;

    ctxEl.style.display = "block";
    ctxEl.innerHTML =
      "<strong>Контекст калькулятора:</strong> для вкладки «" + tabLabel +
      "» нет фиксированного пресета (там хай-энд / нишевой крафт без единой формулы круга). " +
      "Сейчас ниже открыт расчёт для <strong>«" + recipeName +
      "»</strong> — ты можешь переключить рецепт вручную в списке выше.";
  }

  function initRecipeTabs() {
    const tabBtns = document.querySelectorAll("[data-recipe-tab]");
    const tabPanels = document.querySelectorAll("[data-recipe-panel]");

    tabBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        const target = btn.getAttribute("data-recipe-tab");
        tabBtns.forEach(function (b) {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", String(active));
        });
        tabPanels.forEach(function (panel) {
          panel.classList.toggle(
            "is-active",
            panel.getAttribute("data-recipe-panel") === target
          );
        });

        // Sync EV calculator if recipe exists in EV model; otherwise show contextual note
        if (craftingData && craftingData.recipes[target]) {
          activeNonPresetTab = null;
          selectCalcRecipe(target);
        } else {
          activeNonPresetTab = target;
          updateTabContextNote();
        }
      });
    });
  }

  function selectCalcRecipe(recipeId) {
    if (!craftingData || !craftingData.recipes[recipeId]) return;
    currentRecipeId = recipeId;
    const recipe = craftingData.recipes[recipeId];

    const selectEl = document.getElementById("ev-recipe-select");
    const rangeEl = document.getElementById("ev-base-range");
    const inputEl = document.getElementById("ev-base-input");

    if (selectEl && selectEl.value !== recipeId) {
      selectEl.value = recipeId;
    }
    if (rangeEl) {
      rangeEl.min = String(recipe.minBasePrice);
      rangeEl.max = String(recipe.maxBasePrice);
      rangeEl.step = String(recipe.stepBasePrice);
      rangeEl.value = String(recipe.defaultBasePrice);
    }
    if (inputEl) {
      inputEl.step = String(recipe.stepBasePrice);
      inputEl.value = String(recipe.defaultBasePrice);
    }
    updateTabContextNote();
    renderEV();
  }

  function renderEV() {
    if (!craftingData) return;
    const recipe = craftingData.recipes[currentRecipeId];
    const market = craftingData.marketMultipliers[currentMarket];
    if (!recipe || !market) return;

    const inputEl = document.getElementById("ev-base-input");
    const rawVal = parseFloat(inputEl ? inputEl.value : recipe.defaultBasePrice);
    const basePrice = Math.max(0, Number.isFinite(rawVal) ? rawVal : 0);
    const snap = computeEVSnapshot(recipe, market, basePrice);

    // Update DOM
    const noteEl = document.getElementById("ev-currency-note");
    if (noteEl) {
      noteEl.innerHTML =
        "<strong>Валюта на круг (" + recipe.craftCurrencyCost.toFixed(2) + " Div):</strong> " +
        recipe.currencyNote +
        " &middot; <em>" + market.desc + "</em>";
    }

    const costEl = document.getElementById("ev-cost");
    const costSubEl = document.getElementById("ev-cost-sub");
    const profitEl = document.getElementById("ev-profit");
    const revSubEl = document.getElementById("ev-rev-sub");
    const roiEl = document.getElementById("ev-roi");
    const marketSubEl = document.getElementById("ev-market-sub");
    const breakevenEl = document.getElementById("ev-breakeven");
    const bankrollEl = document.getElementById("ev-bankroll");
    const plossEl = document.getElementById("ev-ploss");

    if (costEl) costEl.textContent = fmtDiv(snap.totalCost, false);
    if (costSubEl) costSubEl.textContent = "база " + snap.basePrice.toFixed(2) + "d + сферы " + recipe.craftCurrencyCost.toFixed(2) + "d";

    if (profitEl) {
      profitEl.textContent = fmtDiv(snap.evProfit, true);
      profitEl.classList.toggle("is-pos", snap.evProfit >= 0);
      profitEl.classList.toggle("is-neg", snap.evProfit < 0);
    }
    if (revSubEl) revSubEl.textContent = "ср. выручка: " + fmtDiv(snap.evRevenue, false);

    if (roiEl) {
      roiEl.textContent = fmtPct(snap.roiPct, true);
      roiEl.classList.toggle("is-pos", snap.roiPct >= 0);
      roiEl.classList.toggle("is-neg", snap.roiPct < 0);
    }
    if (marketSubEl) marketSubEl.textContent = market.label;

    if (breakevenEl) {
      breakevenEl.textContent = snap.breakevenBase.toFixed(2) + " Div";
      breakevenEl.classList.toggle("is-pos", snap.basePrice <= snap.breakevenBase);
      breakevenEl.classList.toggle("is-neg", snap.basePrice > snap.breakevenBase);
    }

    if (bankrollEl) bankrollEl.textContent = "~" + snap.recBank + " Div";
    if (plossEl) plossEl.textContent = "риск минуса за 10: " + snap.pLoss10.toFixed(1) + "%";

    // Render stacked outcome bar & legend
    const barEl = document.getElementById("ev-outcome-bar");
    const legendEl = document.getElementById("ev-outcome-legend");
    const segClasses = {
      brick: "seg-brick",
      mid: "seg-mid",
      good: "seg-good",
      top: "seg-top",
    };

    if (barEl && legendEl) {
      barEl.innerHTML = snap.computedBuckets
        .map(function (b) {
          const pct = (b.prob * 100).toFixed(2);
          return (
            '<div class="outcome-seg ' + (segClasses[b.key] || "seg-mid") +
            '" style="width:' + pct + '%" title="' + b.label + ": " + (b.prob * 100).toFixed(1) + '%"></div>'
          );
        })
        .join("");

      legendEl.innerHTML = snap.computedBuckets
        .map(function (b) {
          return (
            '<div class="legend-item">' +
            '<span class="legend-dot ' + (segClasses[b.key] || "seg-mid") + '"></span>' +
            "<div>" +
            '<div style="font-weight:700;color:var(--ink);">' + b.label + "</div>" +
            '<div class="num" style="color:var(--ink-muted);">' +
            (b.prob * 100).toFixed(1) + "% &middot; ~" + b.effPrice.toFixed(1) + " Div" +
            "</div>" +
            "</div>" +
            "</div>"
          );
        })
        .join("");
    }
  }

  function initCalculatorEvents() {
    const selectEl = document.getElementById("ev-recipe-select");
    const rangeEl = document.getElementById("ev-base-range");
    const inputEl = document.getElementById("ev-base-input");
    const marketBtns = document.querySelectorAll("[data-market]");

    if (selectEl) {
      selectEl.addEventListener("change", function () {
        activeNonPresetTab = null;
        selectCalcRecipe(selectEl.value);
      });
    }

    if (rangeEl && inputEl) {
      rangeEl.addEventListener("input", function () {
        inputEl.value = rangeEl.value;
        renderEV();
      });
      inputEl.addEventListener("input", function () {
        const v = parseFloat(inputEl.value);
        if (!Number.isNaN(v)) {
          const clamped = Math.min(parseFloat(rangeEl.max), Math.max(parseFloat(rangeEl.min), v));
          rangeEl.value = String(clamped);
        }
        renderEV();
      });
    }

    marketBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        currentMarket = btn.getAttribute("data-market") || "base";
        marketBtns.forEach(function (b) {
          b.classList.toggle("is-active", b === btn);
        });
        renderEV();
      });
    });
  }

  function initLightbox() {
    const lightbox = document.getElementById("poster-lightbox");
    const imgEl = document.getElementById("lightbox-img");
    const titleEl = document.getElementById("lightbox-title");
    const dlEl = document.getElementById("lightbox-download");
    const closeBtn = document.getElementById("lightbox-close");
    if (!lightbox || !imgEl) return;

    function openLightbox(src, title) {
      imgEl.src = src;
      if (titleEl) titleEl.textContent = title || "Постер";
      if (dlEl) dlEl.href = src;
      lightbox.classList.add("is-open");
      document.body.style.overflow = "hidden";
    }

    function closeLightbox() {
      lightbox.classList.remove("is-open");
      document.body.style.overflow = "";
    }

    document.querySelectorAll("[data-lightbox-src]").forEach(function (el) {
      el.addEventListener("click", function () {
        openLightbox(el.getAttribute("data-lightbox-src"), el.getAttribute("data-lightbox-title"));
      });
    });

    if (closeBtn) closeBtn.addEventListener("click", closeLightbox);
    lightbox.addEventListener("click", function (e) {
      if (e.target === lightbox) closeLightbox();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && lightbox.classList.contains("is-open")) {
        closeLightbox();
      }
    });
  }

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", function () {
      initRecipeTabs();
      initCalculatorEvents();
      initLightbox();

      fetch("./data/crafting.json")
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        })
        .then(function (data) {
          craftingData = data;
          selectCalcRecipe("gloves");
        })
        .catch(function (err) {
          const noteEl = document.getElementById("ev-currency-note");
          if (noteEl) {
            noteEl.textContent = "Не удалось загрузить data/crafting.json: " + err.message;
          }
        });
    });
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      computePLoss10: computePLoss10,
      computeRecommendedBankroll: computeRecommendedBankroll,
      computeEVSnapshot: computeEVSnapshot,
      NON_PRESET_TAB_LABELS: NON_PRESET_TAB_LABELS,
    };
  }
})();
