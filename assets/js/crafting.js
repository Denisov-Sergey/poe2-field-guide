/* Interactive Crafting Tabs, Live EV Calculator (from data/crafting.json), and Poster Lightbox */
(function () {
  "use strict";

  let craftingData = null;
  let currentRecipeId = "gloves";
  let currentMarket = "base";

  function fmtDiv(val, withSign) {
    const sign = withSign && val > 0 ? "+" : "";
    return sign + val.toFixed(2) + " Div";
  }

  function fmtPct(val, withSign) {
    const sign = withSign && val > 0 ? "+" : "";
    return sign + val.toFixed(1) + "%";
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

        // Sync EV calculator if recipe exists in EV model
        if (craftingData && craftingData.recipes[target]) {
          selectCalcRecipe(target);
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
    renderEV();
  }

  function renderEV() {
    if (!craftingData) return;
    const recipe = craftingData.recipes[currentRecipeId];
    const market = craftingData.marketMultipliers[currentMarket];
    if (!recipe || !market) return;

    const inputEl = document.getElementById("ev-base-input");
    const basePrice = Math.max(0, parseFloat(inputEl ? inputEl.value : recipe.defaultBasePrice) || 0);
    const totalCost = basePrice + recipe.craftCurrencyCost;

    let evRevenue = 0;
    const computedBuckets = recipe.buckets.map(function (b) {
      const mult = b.kind === "mid" ? market.midMult : (b.kind === "brick" ? 1.0 : market.goodMult);
      const effPrice = b.basePrice * mult;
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

    if (costEl) costEl.textContent = fmtDiv(totalCost, false);
    if (costSubEl) costSubEl.textContent = "база " + basePrice.toFixed(2) + "d + сферы " + recipe.craftCurrencyCost.toFixed(2) + "d";

    if (profitEl) {
      profitEl.textContent = fmtDiv(evProfit, true);
      profitEl.classList.toggle("is-pos", evProfit >= 0);
      profitEl.classList.toggle("is-neg", evProfit < 0);
    }
    if (revSubEl) revSubEl.textContent = "ср. выручка: " + fmtDiv(evRevenue, false);

    if (roiEl) {
      roiEl.textContent = fmtPct(roiPct, true);
      roiEl.classList.toggle("is-pos", roiPct >= 0);
      roiEl.classList.toggle("is-neg", roiPct < 0);
    }
    if (marketSubEl) marketSubEl.textContent = market.label;

    if (breakevenEl) {
      breakevenEl.textContent = breakevenBase.toFixed(2) + " Div";
      breakevenEl.classList.toggle("is-pos", basePrice <= breakevenBase);
      breakevenEl.classList.toggle("is-neg", basePrice > breakevenBase);
    }

    // Scale recommended bankroll gently if user raises base price above default
    const baseDelta = Math.max(0, basePrice - recipe.defaultBasePrice);
    const recBank = Math.round((recipe.recommendedBankroll[currentMarket] || 15) + baseDelta * 3);
    if (bankrollEl) bankrollEl.textContent = "~" + recBank + " Div";
    if (plossEl) plossEl.textContent = "риск минуса за 10: " + (recipe.pLoss10[currentMarket] ?? 0).toFixed(1) + "%";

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
      barEl.innerHTML = computedBuckets
        .map(function (b) {
          const pct = (b.prob * 100).toFixed(2);
          return (
            '<div class="outcome-seg ' + (segClasses[b.key] || "seg-mid") +
            '" style="width:' + pct + '%" title="' + b.label + ": " + (b.prob * 100).toFixed(1) + '%"></div>'
          );
        })
        .join("");

      legendEl.innerHTML = computedBuckets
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
})();
