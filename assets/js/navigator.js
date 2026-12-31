import {
  filterRecipes,
  createWalkState,
  applyChoice,
  stepBack,
  resolveDeepLink
} from "./navigator-engine.js";

const DATA_URL = "./data/craft-trees.json";
const FALLBACK_ICON = "./assets/icons/divine.png";

const STATUS_BADGES = {
  active: { label: "Рабочий", cls: "badge-emerald" },
  caution: { label: "Осторожно", cls: "badge-gold" },
  hypothesis: { label: "Гипотеза", cls: "badge-crimson" }
};

const OUTCOME_META = {
  profit: { title: "Профитный финал", cls: "outcome-profit", cardCls: "is-terminal-profit" },
  salvage: { title: "Слив / Окупаемость", cls: "outcome-salvage", cardCls: "is-terminal-salvage" },
  brick: { title: "Стоп / Брик", cls: "outcome-brick", cardCls: "is-terminal-brick" },
  neutral: { title: "Завершение ветки", cls: "outcome-neutral", cardCls: "" }
};

const state = {
  catalog: null,
  recipes: [],
  categoryMap: new Map(),
  budgetMap: new Map(),
  statusMap: new Map(),
  filters: {
    category: "all",
    budgetTier: "all",
    status: "all",
    query: ""
  },
  activeRecipe: null,
  walkState: null,
  viewMode: "algorithm",
  focusedSheetStepId: null
};

const dom = {};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeRelativePath(path, fallback = "") {
  const str = String(path ?? "").trim();
  if (/^\.\/[a-zA-Z0-9._/#?=&%-]+$/.test(str)) {
    return str;
  }
  return fallback;
}

function formatDiv(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return "0 Div";
  const rounded = Math.round((num + Number.EPSILON) * 100) / 100;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(2).replace(/0$/, "")} Div`;
}

function cacheDom() {
  dom.metaCount = document.getElementById("nav-meta-count");
  dom.metaPatch = document.getElementById("nav-meta-patch");
  dom.notFound = document.getElementById("nav-not-found");
  dom.notFoundText = document.getElementById("nav-not-found-text");
  dom.notFoundClose = document.getElementById("nav-not-found-close");
  dom.errorBox = document.getElementById("nav-error");
  dom.errorText = document.getElementById("nav-error-text");
  dom.retryBtn = document.getElementById("nav-retry-btn");

  dom.showcase = document.getElementById("nav-showcase");
  dom.search = document.getElementById("nav-search");
  dom.budget = document.getElementById("nav-budget");
  dom.status = document.getElementById("nav-status");
  dom.categoryChips = document.getElementById("nav-category-chips");
  dom.count = document.getElementById("nav-count");
  dom.resetFilters = document.getElementById("nav-reset-filters");
  dom.recipeGrid = document.getElementById("nav-recipe-grid");

  dom.workspace = document.getElementById("nav-workspace");
  dom.backToList = document.getElementById("nav-back-to-list");
  dom.modeBtnAlgorithm = document.getElementById("mode-btn-algorithm");
  dom.modeBtnCheatsheet = document.getElementById("mode-btn-cheatsheet");
  dom.recipeHeader = document.getElementById("nav-recipe-header");
  dom.panelAlgorithm = document.getElementById("nav-panel-algorithm");
  dom.panelCheatsheet = document.getElementById("nav-panel-cheatsheet");
  dom.stepStage = document.getElementById("nav-step-stage");
  dom.tracker = document.getElementById("nav-tracker");
  dom.history = document.getElementById("nav-history");
  dom.cheatsheetList = document.getElementById("nav-cheatsheet-list");
}

function updateUrlRecipeParam(recipeId) {
  if (typeof window === "undefined" || !window.history || !window.location) return;
  try {
    const url = new URL(window.location.href);
    if (recipeId) {
      url.searchParams.set("recipe", recipeId);
    } else {
      url.searchParams.delete("recipe");
    }
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  } catch {
    // Ignore history API restrictions in opaque origins
  }
}

function showNotFoundNotice(notFoundId) {
  if (!dom.notFound || !dom.notFoundText) return;
  if (!notFoundId) {
    dom.notFound.hidden = true;
    return;
  }
  dom.notFoundText.textContent = `Рецепт «${notFoundId}» не найден в каталоге. Выбери подходящий рецепт из списка ниже.`;
  dom.notFound.hidden = false;
}

function populateCatalogControls(data) {
  state.categoryMap = new Map();
  state.budgetMap = new Map();
  state.statusMap = new Map();

  const categories = Array.isArray(data.categories) ? data.categories : [];
  const budgetTiers = Array.isArray(data.budgetTiers) ? data.budgetTiers : [];
  const statuses = Array.isArray(data.statuses) ? data.statuses : [];

  categories.forEach((c) => state.categoryMap.set(c.id, c.label));
  budgetTiers.forEach((b) => state.budgetMap.set(b.id, b.label));
  statuses.forEach((s) => state.statusMap.set(s.id, s.label));

  if (dom.categoryChips) {
    const chipsHtml = [
      `<button class="chip-btn is-active" type="button" data-category="all">Все</button>`,
      ...categories.map(
        (cat) =>
          `<button class="chip-btn" type="button" data-category="${escapeHtml(cat.id)}">${escapeHtml(cat.label)}</button>`
      )
    ].join("");
    dom.categoryChips.innerHTML = chipsHtml;
  }

  if (dom.budget && budgetTiers.length > 0) {
    dom.budget.innerHTML = [
      `<option value="all">Все</option>`,
      ...budgetTiers.map(
        (tier) => `<option value="${escapeHtml(tier.id)}">${escapeHtml(tier.label)}</option>`
      )
    ].join("");
  }

  if (dom.status && statuses.length > 0) {
    dom.status.innerHTML = [
      `<option value="all">Все</option>`,
      ...statuses.map(
        (st) => `<option value="${escapeHtml(st.id)}">${escapeHtml(st.label)}</option>`
      )
    ].join("");
  }

  if (dom.metaCount) {
    dom.metaCount.textContent = `${state.recipes.length} рецептов`;
  }
  if (dom.metaPatch && data.meta) {
    const patch = data.meta.patch ? `Патч ${data.meta.patch}` : "Патч 1.0.1";
    const date = data.meta.snapshotDate ? ` · ${data.meta.snapshotDate}` : "";
    dom.metaPatch.textContent = `${patch}${date}`;
  }
}

function getStatusInfo(statusId) {
  const fallback = STATUS_BADGES[statusId] || { label: statusId || "", cls: "" };
  return {
    label: state.statusMap.get(statusId) || fallback.label,
    cls: fallback.cls
  };
}

function getCategoryLabel(categoryId) {
  return state.categoryMap.get(categoryId) || categoryId || "";
}

function renderShowcase() {
  if (!dom.recipeGrid || !dom.count) return;

  const filtered = filterRecipes(state.recipes, state.filters);
  dom.count.textContent = `Показано ${filtered.length} из ${state.recipes.length} рецептов`;

  if (filtered.length === 0) {
    dom.recipeGrid.innerHTML = `
      <div class="nav-empty-state">
        <h3>Рецепты не найдены</h3>
        <p>По текущим фильтрам ничего не нашлось. Попробуй ослабить запрос или сбросить фильтры.</p>
        <button class="btn btn-primary btn-sm" type="button" data-action="reset-filters">Сбросить фильтры</button>
      </div>
    `;
    return;
  }

  dom.recipeGrid.innerHTML = filtered
    .map((recipe) => {
      const iconSrc = safeRelativePath(recipe.icon, FALLBACK_ICON);
      const statusInfo = getStatusInfo(recipe.status);
      const slotCls =
        recipe.status === "active"
          ? "slot-emerald"
          : recipe.status === "caution"
            ? "slot-gold"
            : "slot-crimson";

      return `
        <button class="nav-recipe-card" type="button" data-open-recipe="${escapeHtml(recipe.id)}">
          <div>
            <div class="nav-recipe-card-head">
              <span class="inv-slot ${slotCls}">
                <img src="${escapeHtml(iconSrc)}" alt="${escapeHtml(recipe.titleEn)}" loading="lazy" />
              </span>
              <div class="nav-recipe-card-titles">
                <div class="nav-recipe-card-title">${escapeHtml(recipe.title)}</div>
                <div class="nav-recipe-card-en">${escapeHtml(recipe.titleEn)}</div>
              </div>
            </div>
            <p class="nav-recipe-card-summary" style="margin-top:10px;">${escapeHtml(recipe.summary)}</p>
          </div>
          <div>
            <div class="nav-recipe-card-badges" style="margin-bottom:10px;">
              <span class="badge badge-gold num">${escapeHtml(recipe.budgetLabel)}</span>
              <span class="badge ${escapeHtml(statusInfo.cls)}">${escapeHtml(statusInfo.label)}</span>
              <span class="badge">${escapeHtml(getCategoryLabel(recipe.category))}</span>
            </div>
            <div class="nav-recipe-card-foot">
              <span>Шагов: ${Array.isArray(recipe.steps) ? recipe.steps.length : 0}</span>
              <span>Открыть алгоритм &rarr;</span>
            </div>
          </div>
        </button>
      `;
    })
    .join("");
}

function resetAllFilters() {
  state.filters = {
    category: "all",
    budgetTier: "all",
    status: "all",
    query: ""
  };
  if (dom.search) dom.search.value = "";
  if (dom.budget) dom.budget.value = "all";
  if (dom.status) dom.status.value = "all";
  if (dom.categoryChips) {
    dom.categoryChips.querySelectorAll("[data-category]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-category") === "all");
    });
  }
  renderShowcase();
}

function openRecipe(recipe, { syncUrl = true } = {}) {
  if (!recipe) return;
  state.activeRecipe = recipe;
  state.walkState = createWalkState(recipe);
  state.viewMode = "algorithm";
  state.focusedSheetStepId = null;

  showNotFoundNotice(null);
  if (syncUrl) {
    updateUrlRecipeParam(recipe.id);
  }

  if (dom.showcase) dom.showcase.hidden = true;
  if (dom.workspace) dom.workspace.hidden = false;

  renderWorkspace();
}

function closeRecipe() {
  state.activeRecipe = null;
  state.walkState = null;
  state.focusedSheetStepId = null;
  updateUrlRecipeParam(null);

  if (dom.workspace) dom.workspace.hidden = true;
  if (dom.showcase) dom.showcase.hidden = false;
  renderShowcase();
}

function setViewMode(mode) {
  if (mode !== "algorithm" && mode !== "cheatsheet") return;
  state.viewMode = mode;
  // WalkState is intentionally untouched when switching between algorithm <-> cheatsheet
  updateModeUi();
  if (mode === "cheatsheet") {
    renderCheatsheet();
  } else {
    renderAlgorithm();
  }
}

function updateModeUi() {
  const isAlgo = state.viewMode === "algorithm";
  if (dom.modeBtnAlgorithm) {
    dom.modeBtnAlgorithm.classList.toggle("is-active", isAlgo);
    dom.modeBtnAlgorithm.setAttribute("aria-selected", String(isAlgo));
  }
  if (dom.modeBtnCheatsheet) {
    dom.modeBtnCheatsheet.classList.toggle("is-active", !isAlgo);
    dom.modeBtnCheatsheet.setAttribute("aria-selected", String(!isAlgo));
  }
  if (dom.panelAlgorithm) dom.panelAlgorithm.hidden = !isAlgo;
  if (dom.panelCheatsheet) dom.panelCheatsheet.hidden = isAlgo;
}

function renderWorkspace() {
  if (!state.activeRecipe || !state.walkState) return;
  renderRecipeHeader();
  updateModeUi();
  renderAlgorithm();
  renderCheatsheet();
}

function renderRecipeHeader() {
  const recipe = state.activeRecipe;
  if (!recipe || !dom.recipeHeader) return;

  const iconSrc = safeRelativePath(recipe.icon, FALLBACK_ICON);
  const statusInfo = getStatusInfo(recipe.status);
  const evHref = recipe.evLink ? safeRelativePath(recipe.evLink, "") : "";

  dom.recipeHeader.innerHTML = `
    <div class="nav-recipe-header-top">
      <div class="nav-recipe-title-row">
        <span class="inv-slot inv-slot-lg slot-gold">
          <img src="${escapeHtml(iconSrc)}" alt="${escapeHtml(recipe.titleEn)}" />
        </span>
        <div>
          <h2>${escapeHtml(recipe.title)}</h2>
          <div class="nav-recipe-en">${escapeHtml(recipe.titleEn)}</div>
          <div class="nav-recipe-card-badges">
            <span class="badge badge-gold num">${escapeHtml(recipe.budgetLabel)}</span>
            <span class="badge ${escapeHtml(statusInfo.cls)}">${escapeHtml(statusInfo.label)}</span>
            <span class="badge">${escapeHtml(getCategoryLabel(recipe.category))}</span>
          </div>
        </div>
      </div>

      ${
        evHref
          ? `<div class="nav-recipe-actions">
              <a class="btn btn-emerald btn-sm" href="${escapeHtml(evHref)}">Открыть в EV-калькуляторе &rarr;</a>
            </div>`
          : ""
      }
    </div>

    <p style="font-size:14.5px;color:var(--ink-soft);margin-bottom:0;">${escapeHtml(recipe.summary)}</p>

    <div class="nav-notes-grid">
      <div class="callout callout-emerald nav-note-box">
        <strong>Вечная механика</strong>
        <span>${escapeHtml(recipe.evergreenNote)}</span>
      </div>
      <div class="callout callout-gold nav-note-box">
        <strong>Цены лиги</strong>
        <span>${escapeHtml(recipe.leaguePriceNote)}</span>
      </div>
    </div>
  `;
}

function getCurrentStep(recipe, walkState) {
  if (!recipe || !walkState || !Array.isArray(recipe.steps)) return null;
  return recipe.steps.find((s) => s.id === walkState.currentStepId) || null;
}

function renderAlgorithm() {
  const recipe = state.activeRecipe;
  const walk = state.walkState;
  if (!recipe || !walk) return;

  const step = getCurrentStep(recipe, walk);
  renderTracker(walk);
  renderHistory(walk);

  if (!dom.stepStage) return;
  if (!step) {
    dom.stepStage.innerHTML = `
      <div class="callout callout-crimson">
        <div class="callout-title">Шаг не найден</div>
        <p>Не удалось найти шаг с идентификатором <code>${escapeHtml(walk.currentStepId)}</code>.</p>
      </div>
    `;
    return;
  }

  const iconSrc = safeRelativePath(step.icon, FALLBACK_ICON);
  const stepNum = walk.history.length + 1;
  const volLabel = step.volatility === "market" ? "Цена зависит от рынка" : "Вечная механика";
  const volCls = step.volatility === "market" ? "badge-gold" : "badge-emerald";
  const costText = step.costLabel ? step.costLabel : formatDiv(step.costDiv);

  const isTerminal = step.kind === "terminal";
  const outcomeInfo = OUTCOME_META[step.outcomeTone] || OUTCOME_META.neutral;
  const cardExtraCls = isTerminal ? outcomeInfo.cardCls : "";

  const warningHtml = step.warning
    ? `
      <div class="callout callout-crimson nav-step-warning" role="note">
        <div class="callout-title">Осторожно</div>
        <p style="font-size:13.5px;">${escapeHtml(step.warning)}</p>
      </div>
    `
    : "";

  let actionSectionHtml = "";
  if (isTerminal) {
    actionSectionHtml = `
      <div class="nav-terminal-banner ${escapeHtml(outcomeInfo.cls)}">
        <div class="nav-terminal-title">${escapeHtml(outcomeInfo.title)}</div>
        <div class="num" style="font-size:14px;">Итого вложено по цепочке: <strong>${escapeHtml(formatDiv(walk.totalDiv))}</strong></div>
      </div>
      <div class="nav-terminal-actions">
        <button class="btn btn-primary" type="button" data-action="restart-walk">Пройти ещё раз</button>
        <button class="btn" type="button" data-action="step-back" ${walk.history.length === 0 ? "disabled" : ""}>&larr; Назад на шаг</button>
      </div>
    `;
  } else {
    const choices = Array.isArray(step.choices) ? step.choices : [];
    actionSectionHtml = `
      <div class="nav-choices-heading">Что выпало? Выбери исход:</div>
      <div class="nav-choices-list">
        ${choices
          .map((choice, idx) => {
            const extraCost = Number(choice.extraCostDiv || 0);
            const extraBadge =
              extraCost > 0
                ? `<span class="badge badge-gold num">+${escapeHtml(formatDiv(extraCost))}</span>`
                : "";
            return `
              <button
                class="nav-choice-btn tone-${escapeHtml(choice.tone || "mid")}"
                type="button"
                data-choice-index="${idx}"
              >
                <span>${escapeHtml(choice.label)}</span>
                <span class="nav-choice-meta">
                  ${extraBadge}
                  <span aria-hidden="true">&rarr;</span>
                </span>
              </button>
            `;
          })
          .join("")}
      </div>
    `;
  }

  dom.stepStage.innerHTML = `
    <div class="nav-step-card ${escapeHtml(cardExtraCls)}">
      <div class="nav-step-head">
        <span class="inv-slot inv-slot-lg">
          <img src="${escapeHtml(iconSrc)}" alt="${escapeHtml(step.title)}" />
        </span>
        <div class="nav-step-head-body">
          <div class="nav-step-kicker">
            <span class="badge">Шаг ${stepNum}</span>
            <span class="badge badge-gold num">${escapeHtml(costText)}</span>
            <span class="badge ${escapeHtml(volCls)}">${escapeHtml(volLabel)}</span>
          </div>
          <h3 class="nav-step-title">${escapeHtml(step.title)}</h3>
        </div>
      </div>

      <p class="nav-step-instruction">${escapeHtml(step.instruction)}</p>
      ${warningHtml}
      ${actionSectionHtml}
    </div>
  `;
}

function renderTracker(walk) {
  if (!dom.tracker) return;
  const canBack = walk.history.length > 0;
  dom.tracker.innerHTML = `
    <div class="nav-tracker-grid">
      <div class="nav-tracker-kpi">
        <div class="nav-tracker-label">Потрачено</div>
        <div class="nav-tracker-val is-gold num">${escapeHtml(formatDiv(walk.totalDiv))}</div>
      </div>
      <div class="nav-tracker-kpi">
        <div class="nav-tracker-label">Пройдено шагов</div>
        <div class="nav-tracker-val num">${walk.history.length}</div>
      </div>
    </div>
    <div class="nav-tracker-actions">
      <button class="btn btn-sm" type="button" data-action="step-back" ${canBack ? "" : "disabled"}>&larr; Назад на шаг</button>
      <button class="btn btn-sm" type="button" data-action="restart-walk" ${canBack ? "" : "disabled"}>Сначала</button>
    </div>
  `;
}

function renderHistory(walk) {
  if (!dom.history) return;
  if (!walk.history.length) {
    dom.history.innerHTML = `
      <h3>История шагов</h3>
      <p class="nav-history-empty">Ты на стартовом шаге. После выбора исхода здесь появится цепочка решений и трат.</p>
    `;
    return;
  }

  const itemsHtml = walk.history
    .map(
      (entry, index) => `
        <li class="nav-history-item tone-${escapeHtml(entry.choiceTone || "mid")}">
          <div class="nav-history-step">${index + 1}. ${escapeHtml(entry.stepTitle)}</div>
          <div class="nav-history-choice">
            <span>${escapeHtml(entry.choiceLabel)}</span>
            <span class="nav-history-cost num">+${escapeHtml(formatDiv(entry.addedDiv))}</span>
          </div>
        </li>
      `
    )
    .join("");

  dom.history.innerHTML = `
    <h3>История шагов (${walk.history.length})</h3>
    <ol class="nav-history-list">${itemsHtml}</ol>
  `;
}

function renderCheatsheet() {
  const recipe = state.activeRecipe;
  const walk = state.walkState;
  if (!recipe || !walk || !dom.cheatsheetList) return;

  const steps = Array.isArray(recipe.steps) ? recipe.steps : [];
  const stepTitleById = new Map(steps.map((s) => [s.id, s.title]));
  const visitedIds = new Set(walk.history.map((h) => h.stepId));

  dom.cheatsheetList.innerHTML = steps
    .map((step, idx) => {
      const iconSrc = safeRelativePath(step.icon, FALLBACK_ICON);
      const isCurrent = step.id === walk.currentStepId;
      const isFocused = step.id === state.focusedSheetStepId;
      const isVisited = visitedIds.has(step.id);
      const costText = step.costLabel ? step.costLabel : formatDiv(step.costDiv);

      const statusBadges = [
        isCurrent ? `<span class="badge badge-gold">Текущий шаг</span>` : "",
        !isCurrent && isVisited ? `<span class="badge badge-emerald">Пройден</span>` : "",
        step.kind === "terminal" ? `<span class="badge">Финал</span>` : ""
      ]
        .filter(Boolean)
        .join("");

      const branchesHtml =
        step.kind === "action" && Array.isArray(step.choices) && step.choices.length > 0
          ? `<div class="nav-sheet-branches">
              ${step.choices
                .map((choice) => {
                  const targetTitle = stepTitleById.get(choice.nextStepId) || choice.nextStepId;
                  const extra = Number(choice.extraCostDiv || 0);
                  const extraText = extra > 0 ? ` (+${formatDiv(extra)})` : "";
                  return `
                    <div class="nav-sheet-branch tone-${escapeHtml(choice.tone || "mid")}">
                      <span><strong>${escapeHtml(choice.label)}</strong>${escapeHtml(extraText)}</span>
                      <button
                        class="nav-sheet-jump"
                        type="button"
                        data-jump-step="${escapeHtml(choice.nextStepId)}"
                      >
                        &rarr; ${escapeHtml(targetTitle)}
                      </button>
                    </div>
                  `;
                })
                .join("")}
            </div>`
          : `<div class="nav-sheet-branch">
              <span><strong>Итог ветки:</strong> ${escapeHtml((OUTCOME_META[step.outcomeTone] || OUTCOME_META.neutral).title)}</span>
            </div>`;

      return `
        <article
          class="nav-sheet-step ${isCurrent ? "is-current" : ""} ${isFocused ? "is-focused" : ""}"
          data-sheet-step="${escapeHtml(step.id)}"
          tabindex="0"
        >
          <div class="nav-sheet-head">
            <div class="nav-sheet-head-left">
              <span class="inv-slot inv-slot-sm">
                <img src="${escapeHtml(iconSrc)}" alt="${escapeHtml(step.title)}" loading="lazy" />
              </span>
              <div>
                <div class="nav-sheet-title">${idx + 1}. ${escapeHtml(step.title)}</div>
                <div class="nav-recipe-card-badges" style="margin-top:4px;">
                  <span class="badge badge-gold num">${escapeHtml(costText)}</span>
                  ${statusBadges}
                </div>
              </div>
            </div>
          </div>
          <p class="nav-sheet-instruction">${escapeHtml(step.instruction)}</p>
          ${
            step.warning
              ? `<p style="font-size:13px;color:var(--crimson);font-weight:700;margin-bottom:8px;">Внимание: ${escapeHtml(step.warning)}</p>`
              : ""
          }
          ${branchesHtml}
        </article>
      `;
    })
    .join("");
}

function focusCheatsheetStep(stepId) {
  if (!stepId) return;
  state.focusedSheetStepId = stepId;
  renderCheatsheet();
  const el = dom.cheatsheetList?.querySelector(`[data-sheet-step="${CSS.escape(stepId)}"]`);
  if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  }
}

function bindEvents() {
  if (dom.notFoundClose) {
    dom.notFoundClose.addEventListener("click", () => showNotFoundNotice(null));
  }

  if (dom.retryBtn) {
    dom.retryBtn.addEventListener("click", () => loadCatalog());
  }

  if (dom.search) {
    dom.search.addEventListener("input", () => {
      state.filters.query = dom.search.value;
      renderShowcase();
    });
  }

  if (dom.budget) {
    dom.budget.addEventListener("change", () => {
      state.filters.budgetTier = dom.budget.value;
      renderShowcase();
    });
  }

  if (dom.status) {
    dom.status.addEventListener("change", () => {
      state.filters.status = dom.status.value;
      renderShowcase();
    });
  }

  if (dom.categoryChips) {
    dom.categoryChips.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-category]");
      if (!btn) return;
      const cat = btn.getAttribute("data-category") || "all";
      state.filters.category = cat;
      dom.categoryChips.querySelectorAll("[data-category]").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderShowcase();
    });
  }

  if (dom.resetFilters) {
    dom.resetFilters.addEventListener("click", resetAllFilters);
  }

  if (dom.recipeGrid) {
    dom.recipeGrid.addEventListener("click", (event) => {
      const resetBtn = event.target.closest('[data-action="reset-filters"]');
      if (resetBtn) {
        resetAllFilters();
        return;
      }
      const card = event.target.closest("[data-open-recipe]");
      if (!card) return;
      const id = card.getAttribute("data-open-recipe");
      const recipe = state.recipes.find((r) => r.id === id);
      if (recipe) openRecipe(recipe);
    });
  }

  if (dom.backToList) {
    dom.backToList.addEventListener("click", closeRecipe);
  }

  if (dom.modeBtnAlgorithm) {
    dom.modeBtnAlgorithm.addEventListener("click", () => setViewMode("algorithm"));
  }

  if (dom.modeBtnCheatsheet) {
    dom.modeBtnCheatsheet.addEventListener("click", () => setViewMode("cheatsheet"));
  }

  if (dom.workspace) {
    dom.workspace.addEventListener("click", (event) => {
      const choiceBtn = event.target.closest("[data-choice-index]");
      if (choiceBtn && state.activeRecipe && state.walkState) {
        const idx = Number.parseInt(choiceBtn.getAttribute("data-choice-index") || "", 10);
        state.walkState = applyChoice(state.activeRecipe, state.walkState, idx);
        renderAlgorithm();
        return;
      }

      const actionBtn = event.target.closest("[data-action]");
      if (actionBtn && state.activeRecipe && state.walkState) {
        const action = actionBtn.getAttribute("data-action");
        if (action === "step-back") {
          state.walkState = stepBack(state.activeRecipe, state.walkState);
          renderAlgorithm();
        } else if (action === "restart-walk") {
          state.walkState = createWalkState(state.activeRecipe);
          renderAlgorithm();
        }
        return;
      }

      const jumpBtn = event.target.closest("[data-jump-step]");
      if (jumpBtn) {
        event.stopPropagation();
        focusCheatsheetStep(jumpBtn.getAttribute("data-jump-step"));
        return;
      }

      const sheetCard = event.target.closest("[data-sheet-step]");
      if (sheetCard) {
        state.focusedSheetStepId = sheetCard.getAttribute("data-sheet-step");
        renderCheatsheet();
      }
    });
  }
}

async function loadCatalog() {
  if (dom.errorBox) dom.errorBox.hidden = true;
  if (dom.count) dom.count.textContent = "Загрузка рецептов...";

  try {
    const response = await fetch(DATA_URL, { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    if (!data || !Array.isArray(data.recipes)) {
      throw new Error("Некорректный формат каталога рецептов");
    }

    state.catalog = data;
    state.recipes = data.recipes;
    populateCatalogControls(data);

    const deep = resolveDeepLink(state.recipes, window.location.search);
    if (deep.recipe) {
      openRecipe(deep.recipe, { syncUrl: false });
    } else {
      if (deep.notFoundId) {
        showNotFoundNotice(deep.notFoundId);
      }
      if (dom.workspace) dom.workspace.hidden = true;
      if (dom.showcase) dom.showcase.hidden = false;
      renderShowcase();
    }
  } catch (err) {
    if (dom.showcase) dom.showcase.hidden = true;
    if (dom.workspace) dom.workspace.hidden = true;
    if (dom.errorText) {
      dom.errorText.textContent = `Ошибка загрузки ${DATA_URL}: ${err instanceof Error ? err.message : String(err)}`;
    }
    if (dom.errorBox) dom.errorBox.hidden = false;
    if (dom.metaCount) dom.metaCount.textContent = "Ошибка загрузки";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  cacheDom();
  bindEvents();
  loadCatalog();
});
