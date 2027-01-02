/* ==========================================================================
   Метода крафта 1.0 (handbook.js)
   Pure exported logic for unit tests + vanilla DOM renderer.
   ========================================================================== */

/**
 * Calculate minimum item value increase (ΔV in Div) required for an expensive omen to pay off.
 * Formula: ΔV = omenPrice / (hitChancePct / 100)
 *
 * @param {object} params
 * @param {number} params.omenPrice - Price of the omen in Divine Orbs (>= 0)
 * @param {number} params.hitChancePct - Hit probability in percent (0 < pct <= 100)
 * @returns {{ valid: boolean, thresholdDiv: number | null, error?: string }}
 */
export function calcOmenThreshold({ omenPrice, hitChancePct }) {
  const price = Number(omenPrice);
  const pct = Number(hitChancePct);

  if (!Number.isFinite(price) || price < 0) {
    return { valid: false, thresholdDiv: null, error: "Цена омена должна быть числом ≥ 0" };
  }
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
    return { valid: false, thresholdDiv: null, error: "Шанс должен быть в диапазоне (0, 100]%" };
  }

  const thresholdDiv = Math.round((price / (pct / 100)) * 100) / 100;
  return { valid: true, thresholdDiv };
}

/**
 * Find the matching wizard recommendation for (archetypeId, stageId).
 *
 * @param {Array<object>} combinations
 * @param {string} archetypeId
 * @param {string} stageId
 * @returns {object | null}
 */
export function getWizardRecommendation(combinations, archetypeId, stageId) {
  if (!Array.isArray(combinations)) return null;
  return (
    combinations.find(
      (item) => item.archetypeId === archetypeId && item.stageId === stageId
    ) || null
  );
}

/**
 * Filter Forgemarks & Bloodvials by slot category and search query.
 *
 * @param {Array<object>} items
 * @param {{ slot?: string, query?: string }} [filters]
 * @returns {Array<object>}
 */
export function filterForgemarks(items, { slot = "all", query = "" } = {}) {
  if (!Array.isArray(items)) return [];
  const normalizedSlot = String(slot || "all").trim().toLowerCase();
  const q = String(query || "").trim().toLowerCase();

  return items.filter((item) => {
    if (normalizedSlot !== "all" && item.slotCategory !== normalizedSlot) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      item.name,
      item.type,
      item.slotLabel,
      item.limit,
      item.effect,
      item.price
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDiv(val) {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val.toFixed(2)} Div`;
}

async function initHandbook() {
  const errorBox = document.getElementById("hb-error");
  const errorText = document.getElementById("hb-error-text");
  const retryBtn = document.getElementById("hb-retry-btn");

  if (retryBtn) {
    retryBtn.onclick = () => initHandbook();
  }

  let data;
  try {
    const res = await fetch("./data/handbook.json", { cache: "no-cache" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    data = await res.json();
    if (errorBox) errorBox.hidden = true;
  } catch (err) {
    if (errorBox) {
      errorBox.hidden = false;
      if (errorText) {
        errorText.textContent = `Ошибка загрузки ./data/handbook.json (${err.message}).`;
      }
    }
    return;
  }

  setupWizard(data.wizard);
  setupEconomy(data.economyRules, data.meta.defaults);
  setupArchetypes(data.archetypes);
  setupForgemarks(data.forgemarks);
  setupMythsAndGuides(data.myths, data.guides);
}

/* ==========================================================================
   Section 1: Interactive Decision Wizard
   ========================================================================== */
function setupWizard(wizard) {
  const archRow = document.getElementById("wiz-archetype-row");
  const stageRow = document.getElementById("wiz-stage-row");
  const resultEl = document.getElementById("wiz-result");
  if (!archRow || !stageRow || !resultEl) return;

  let activeArchetype = wizard.archetypes[0]?.id || "phys-weapon";
  let activeStage = wizard.stages[0]?.id || "white";

  function renderControls() {
    archRow.innerHTML = wizard.archetypes
      .map((arch) => {
        const isActive = arch.id === activeArchetype;
        return `
          <button
            class="hb-toggle-btn"
            type="button"
            data-archetype="${escapeHtml(arch.id)}"
            aria-pressed="${isActive}"
          >
            <span class="inv-slot inv-slot-sm${isActive ? " slot-gold" : ""}">
              <img src="${escapeHtml(arch.icon)}" alt="" loading="lazy" />
            </span>
            <span class="hb-toggle-text">
              <span class="hb-toggle-label">${escapeHtml(arch.label)}</span>
              <span class="hb-toggle-sub">${escapeHtml(arch.sub)}</span>
            </span>
          </button>
        `;
      })
      .join("");

    stageRow.innerHTML = wizard.stages
      .map((st, idx) => {
        const isActive = st.id === activeStage;
        return `
          <button
            class="hb-toggle-btn"
            type="button"
            data-stage="${escapeHtml(st.id)}"
            aria-pressed="${isActive}"
          >
            <span class="hb-toggle-text">
              <span class="hb-toggle-label">${idx + 1}. ${escapeHtml(st.label)}</span>
              <span class="hb-toggle-sub">${escapeHtml(st.sub)}</span>
            </span>
          </button>
        `;
      })
      .join("");
  }

  function syncControls() {
    archRow.querySelectorAll("button[data-archetype]").forEach((btn) => {
      const isActive = btn.dataset.archetype === activeArchetype;
      btn.setAttribute("aria-pressed", String(isActive));
      const slot = btn.querySelector(".inv-slot");
      if (slot) slot.classList.toggle("slot-gold", isActive);
    });

    stageRow.querySelectorAll("button[data-stage]").forEach((btn) => {
      const isActive = btn.dataset.stage === activeStage;
      btn.setAttribute("aria-pressed", String(isActive));
    });
  }

  function renderResult() {
    const rec = getWizardRecommendation(
      wizard.combinations,
      activeArchetype,
      activeStage
    );
    const archObj = wizard.archetypes.find((a) => a.id === activeArchetype);
    const stageObj = wizard.stages.find((s) => s.id === activeStage);

    if (!rec) {
      resultEl.innerHTML = `<p class="hb-loading">Комбинация не найдена.</p>`;
      return;
    }

    const stepsHtml = rec.steps
      .map(
        (step, i) => `
          <li class="hb-wiz-step">
            <span class="hb-wiz-step-num num">${i + 1}</span>
            <span>${escapeHtml(step)}</span>
          </li>
        `
      )
      .join("");

    resultEl.innerHTML = `
      <div class="hb-wiz-head">
        <div>
          <span class="badge badge-gold">${escapeHtml(archObj?.label || "")} &middot; ${escapeHtml(stageObj?.label || "")}</span>
          <h3>${escapeHtml(rec.title)}</h3>
        </div>
        <span class="badge badge-emerald">${escapeHtml(rec.costTier)}</span>
      </div>

      <p class="hb-wiz-summary">${escapeHtml(rec.summary)}</p>

      <ol class="hb-wiz-steps">${stepsHtml}</ol>

      <div class="callout callout-crimson">
        <div class="callout-title">Стоп-кран / ловушка стадии</div>
        <p>${escapeHtml(rec.trap)}</p>
      </div>

      <div class="hb-wiz-footer">
        <span class="section-sub">Нужны точные тиры модов и тултипы?</span>
        <a class="btn btn-primary btn-sm" href="${escapeHtml(rec.navigatorLink)}">${escapeHtml(rec.navigatorLabel)} &rarr;</a>
      </div>
    `;
  }

  archRow.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-archetype]");
    if (!btn) return;
    activeArchetype = btn.dataset.archetype;
    syncControls();
    renderResult();
  });

  stageRow.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-stage]");
    if (!btn) return;
    activeStage = btn.dataset.stage;
    syncControls();
    renderResult();
  });

  renderControls();
  renderResult();
}

/* ==========================================================================
   Section 2: 4 Iron Rules + Mini Omen Threshold Calculator
   ========================================================================== */
function setupEconomy(rules, defaults) {
  const grid = document.getElementById("economy-grid");
  if (!grid) return;

  grid.innerHTML = rules
    .map((rule) => {
      const badgeClass =
        rule.badgeTone === "emerald"
          ? "badge-emerald"
          : rule.badgeTone === "crimson"
          ? "badge-crimson"
          : "badge-gold";

      const calcMarkup = rule.hasCalculator
        ? `
          <div class="hb-omen-calc" aria-label="Калькулятор порога окупаемости оменов">
            <div>
              <div class="hb-calc-slider-head">
                <label class="field-label" for="calc-chance-range">Шанс попадания нужного мода</label>
                <strong id="calc-chance-badge" class="badge badge-gold num">${defaults.hitChancePct}%</strong>
              </div>
              <div class="slider-row">
                <input
                  id="calc-chance-range"
                  type="range"
                  min="5"
                  max="80"
                  step="1"
                  value="${defaults.hitChancePct}"
                  aria-label="Ползунок шанса попадания в процентах"
                />
                <input
                  id="calc-chance-num"
                  class="field-input num"
                  type="number"
                  min="5"
                  max="80"
                  step="1"
                  value="${defaults.hitChancePct}"
                  aria-label="Шанс попадания в процентах"
                />
              </div>
            </div>

            <div class="hb-calc-row">
              <div>
                <label class="field-label" for="calc-light-price">Omen of Light (Div)</label>
                <input
                  id="calc-light-price"
                  class="field-input num"
                  type="number"
                  min="0"
                  step="0.01"
                  value="${defaults.omenOfLightDiv}"
                />
              </div>
              <div>
                <label class="field-label" for="calc-whittling-price">Omen of Whittling (Div)</label>
                <input
                  id="calc-whittling-price"
                  class="field-input num"
                  type="number"
                  min="0"
                  step="0.01"
                  value="${defaults.omenOfWhittlingDiv}"
                />
              </div>
            </div>

            <div class="hb-calc-results">
              <div class="hb-calc-kpi">
                <div class="hb-calc-kpi-label">Нужный прирост цены (ΔV) для Omen of Light</div>
                <div id="calc-light-out" class="hb-calc-kpi-val num">—</div>
                <div class="hb-calc-kpi-sub">Ниже — омен сжигает валюту</div>
              </div>
              <div class="hb-calc-kpi">
                <div class="hb-calc-kpi-label">Нужный прирост цены (ΔV) для Whittling</div>
                <div id="calc-whittling-out" class="hb-calc-kpi-val num">—</div>
                <div class="hb-calc-kpi-sub">Учитывай риск сноса low-ilvl мода</div>
              </div>
            </div>

            <div class="hb-calc-hint">
              На средних вещах вместо дорогих оменов бери Forgemarks (${escapeHtml(defaults.forgemarksRangeDiv)}) или продавай вещь как есть.
            </div>
          </div>
        `
        : "";

      return `
        <article class="hb-rule-card${rule.hasCalculator ? " is-featured" : ""}">
          <div class="hb-rule-top">
            <span class="inv-slot inv-slot-sm slot-${escapeHtml(rule.badgeTone || "gold")}">
              <img src="${escapeHtml(rule.icon)}" alt="" loading="lazy" />
            </span>
            <div>
              <div class="hb-rule-meta">
                <span class="hb-rule-num">ПРАВИЛО ${escapeHtml(rule.number)}</span>
                <span class="badge ${badgeClass}">${escapeHtml(rule.badge)}</span>
              </div>
              <h3>${escapeHtml(rule.title)}</h3>
            </div>
          </div>
          <p class="hb-rule-body">${escapeHtml(rule.body)}</p>
          ${calcMarkup}
          <div class="hb-rule-metric num">${escapeHtml(rule.metric)}</div>
        </article>
      `;
    })
    .join("");

  const rangeEl = document.getElementById("calc-chance-range");
  const numEl = document.getElementById("calc-chance-num");
  const badgeEl = document.getElementById("calc-chance-badge");
  const lightPriceEl = document.getElementById("calc-light-price");
  const whittlingPriceEl = document.getElementById("calc-whittling-price");
  const lightOutEl = document.getElementById("calc-light-out");
  const whittlingOutEl = document.getElementById("calc-whittling-out");

  if (!rangeEl || !numEl || !lightPriceEl || !whittlingPriceEl) return;

  function updateCalc() {
    const rawNum = Number(numEl.value);
    const pct =
      Number.isFinite(rawNum) && rawNum > 0
        ? Math.min(80, Math.max(5, rawNum))
        : defaults.hitChancePct;
    rangeEl.value = String(pct);
    if (badgeEl) badgeEl.textContent = `${pct}%`;

    const lightRes = calcOmenThreshold({
      omenPrice: Number(lightPriceEl.value),
      hitChancePct: pct
    });
    const whittlingRes = calcOmenThreshold({
      omenPrice: Number(whittlingPriceEl.value),
      hitChancePct: pct
    });

    if (lightOutEl) {
      lightOutEl.textContent = lightRes.valid ? `+${formatDiv(lightRes.thresholdDiv)}` : "Ошибка";
    }
    if (whittlingOutEl) {
      whittlingOutEl.textContent = whittlingRes.valid ? `+${formatDiv(whittlingRes.thresholdDiv)}` : "Ошибка";
    }
  }

  rangeEl.addEventListener("input", () => {
    numEl.value = rangeEl.value;
    updateCalc();
  });

  numEl.addEventListener("input", () => {
    updateCalc();
  });

  lightPriceEl.addEventListener("input", updateCalc);
  whittlingPriceEl.addEventListener("input", updateCalc);

  updateCalc();
}

/* ==========================================================================
   Section 3: 5 Evergreen Archetypes (Accessible Tabs)
   ========================================================================== */
function setupArchetypes(archetypes) {
  const tablist = document.getElementById("arch-tablist");
  const panelsWrap = document.getElementById("arch-panels");
  if (!tablist || !panelsWrap) return;

  let activeId = archetypes[0]?.id;

  tablist.innerHTML = archetypes
    .map((arch, idx) => {
      const isActive = idx === 0;
      return `
        <button
          id="arch-tab-${escapeHtml(arch.id)}"
          class="tab-btn${isActive ? " is-active" : ""}"
          type="button"
          role="tab"
          aria-selected="${isActive}"
          aria-controls="arch-panel-${escapeHtml(arch.id)}"
          tabindex="${isActive ? "0" : "-1"}"
          data-arch-tab="${escapeHtml(arch.id)}"
        >
          <span class="inv-slot inv-slot-sm">
            <img src="${escapeHtml(arch.icon)}" alt="" loading="lazy" />
          </span>
          <span>
            <strong>${escapeHtml(arch.label)}</strong>
            <span class="tab-sub">${escapeHtml(arch.bases)}</span>
          </span>
        </button>
      `;
    })
    .join("");

  panelsWrap.innerHTML = archetypes
    .map((arch, idx) => {
      const isActive = idx === 0;
      const calloutTone =
        arch.weightTone === "emerald"
          ? "callout-emerald"
          : arch.weightTone === "crimson"
          ? "callout-crimson"
          : "callout-gold";

      const rowsHtml = arch.thresholds
        .map(
          (row) => `
            <tr>
              <td><strong>${escapeHtml(row.mod)}</strong></td>
              <td><span class="badge">${escapeHtml(row.side)}</span></td>
              <td class="num"><strong>ilvl ${escapeHtml(row.ilvl)}</strong></td>
              <td>${escapeHtml(row.note)}</td>
            </tr>
          `
        )
        .join("");

      const essencesHtml = arch.essences
        .map((es) => `<li>${escapeHtml(es)}</li>`)
        .join("");

      return `
        <div
          id="arch-panel-${escapeHtml(arch.id)}"
          class="hb-arch-panel${isActive ? " is-active" : ""}"
          role="tabpanel"
          aria-labelledby="arch-tab-${escapeHtml(arch.id)}"
          ${isActive ? "" : "hidden"}
        >
          <div class="hb-arch-head">
            <div class="hb-arch-title-wrap">
              <span class="inv-slot slot-gold">
                <img src="${escapeHtml(arch.icon)}" alt="" loading="lazy" />
              </span>
              <div>
                <h3>${escapeHtml(arch.label)}</h3>
                <div class="hb-arch-bases">${escapeHtml(arch.bases)}</div>
              </div>
            </div>
            <span class="badge badge-emerald">Кость: ${escapeHtml(arch.bone)}</span>
          </div>

          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Целевой мод (T1 / потолок)</th>
                  <th>Сторона</th>
                  <th>Порог ilvl</th>
                  <th>Практическая заметка</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>

          <div class="hb-arch-meta-grid">
            <div class="hb-arch-box">
              <h4>Ключевые эссенции и сплавы</h4>
              <ul class="hb-arch-list">${essencesHtml}</ul>
            </div>
            <div class="callout ${calloutTone}">
              <div class="callout-title">Веса и ловушки архетипа</div>
              <p>${escapeHtml(arch.weightNote)}</p>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  function activateTab(id, shouldFocus = false) {
    activeId = id;
    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    tabs.forEach((tab) => {
      const isCurrent = tab.dataset.archTab === activeId;
      tab.classList.toggle("is-active", isCurrent);
      tab.setAttribute("aria-selected", String(isCurrent));
      tab.setAttribute("tabindex", isCurrent ? "0" : "-1");
      if (isCurrent && shouldFocus) {
        tab.focus();
      }
    });

    archetypes.forEach((arch) => {
      const panel = document.getElementById(`arch-panel-${arch.id}`);
      if (!panel) return;
      const isCurrent = arch.id === activeId;
      panel.classList.toggle("is-active", isCurrent);
      panel.hidden = !isCurrent;
    });
  }

  tablist.addEventListener("click", (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (!tab) return;
    activateTab(tab.dataset.archTab, false);
  });

  tablist.addEventListener("keydown", (e) => {
    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    const currentIdx = tabs.findIndex((t) => t.dataset.archTab === activeId);
    if (currentIdx === -1) return;

    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = tabs[(currentIdx + 1) % tabs.length];
      activateTab(next.dataset.archTab, true);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = tabs[(currentIdx - 1 + tabs.length) % tabs.length];
      activateTab(prev.dataset.archTab, true);
    } else if (e.key === "Home") {
      e.preventDefault();
      activateTab(tabs[0].dataset.archTab, true);
    } else if (e.key === "End") {
      e.preventDefault();
      activateTab(tabs[tabs.length - 1].dataset.archTab, true);
    }
  });
}

/* ==========================================================================
   Section 4: 13 Forgemarks & Bloodvials
   ========================================================================== */
function setupForgemarks(items) {
  const chipsWrap = document.getElementById("fm-slot-chips");
  const searchInput = document.getElementById("fm-search");
  const resetBtn = document.getElementById("fm-reset-btn");
  const countEl = document.getElementById("fm-count");
  const gridEl = document.getElementById("fm-grid");
  if (!chipsWrap || !searchInput || !gridEl) return;

  let activeSlot = "all";
  let query = "";

  function render() {
    const filtered = filterForgemarks(items, { slot: activeSlot, query });
    if (countEl) {
      countEl.textContent = `Показано: ${filtered.length} из ${items.length}`;
    }

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="hb-empty-state">
          По фильтру ничего не найдено. Сбрось поиск или выбери «Все (13)».
        </div>
      `;
      return;
    }

    gridEl.innerHTML = filtered
      .map((item) => {
        const limitClass =
          item.limitTone === "emerald"
            ? "badge-emerald"
            : item.limitTone === "crimson"
            ? "badge-crimson"
            : "badge-gold";

        return `
          <article class="hb-fm-card${item.blocksFracture ? " is-bloodvial" : ""}">
            <span class="inv-slot inv-slot-sm${item.blocksFracture ? " slot-crimson" : " slot-gold"}">
              <img src="${escapeHtml(item.icon)}" alt="${escapeHtml(item.name)}" loading="lazy" />
            </span>
            <div class="hb-fm-body">
              <div class="hb-fm-head">
                <span class="hb-fm-name">${escapeHtml(item.name)}</span>
                <span class="badge ${limitClass} num">${escapeHtml(item.limit)}</span>
              </div>
              <div class="hb-fm-badges">
                <span class="badge">${escapeHtml(item.slotLabel)}</span>
                <span class="badge">${escapeHtml(item.type)}</span>
                ${
                  item.blocksFracture
                    ? '<span class="badge badge-crimson">Блокирует Fracture</span>'
                    : ""
                }
              </div>
              <p class="hb-fm-effect">${escapeHtml(item.effect)}</p>
              <div class="hb-fm-price num">${escapeHtml(item.price)}</div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  chipsWrap.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-slot]");
    if (!btn) return;
    activeSlot = btn.dataset.slot;
    chipsWrap.querySelectorAll("button[data-slot]").forEach((b) => {
      const isActive = b.dataset.slot === activeSlot;
      b.classList.toggle("is-active", isActive);
      b.setAttribute("aria-pressed", String(isActive));
    });
    render();
  });

  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    render();
  });

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      activeSlot = "all";
      query = "";
      searchInput.value = "";
      chipsWrap.querySelectorAll("button[data-slot]").forEach((b) => {
        const isActive = b.dataset.slot === "all";
        b.classList.toggle("is-active", isActive);
        b.setAttribute("aria-pressed", String(isActive));
      });
      render();
    });
  }

  render();
}

/* ==========================================================================
   Section 5: 10 Broken Advices + Useful 1.0 Guides
   ========================================================================== */
function setupMythsAndGuides(myths, guides) {
  const mythsGrid = document.getElementById("myths-grid");
  const guidesGrid = document.getElementById("guides-grid");

  if (mythsGrid) {
    mythsGrid.innerHTML = myths
      .map(
        (m) => `
          <article class="hb-myth-card">
            <div class="hb-rule-meta">
              <span class="badge badge-crimson num">МИФ #${escapeHtml(m.number)}</span>
              <span class="section-sub">Устарело в 1.0</span>
            </div>
            <div class="hb-myth-old">${escapeHtml(m.oldAdvice)}</div>
            <div class="hb-myth-new"><strong>На самом деле в 1.0:</strong> ${escapeHtml(m.reality)}</div>
          </article>
        `
      )
      .join("");
  }

  if (guidesGrid) {
    guidesGrid.innerHTML = guides
      .map(
        (g) => `
          <div class="hb-guide-pill">
            <div class="hb-guide-name">${escapeHtml(g.name)}</div>
            <div>${escapeHtml(g.focus)}</div>
          </div>
        `
      )
      .join("");
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    initHandbook();
  });
}
