import {
  normalizeSearch,
  filterDossiers,
  filterMods,
  resolveDossierLink
} from "./dossier-engine.js";

const DATA_URL = "./data/dossiers.json";
const FALLBACK_ICON = "./assets/icons/divine.png";

const STATUS_BADGES = {
  active: { label: "Рабочий", cls: "badge-emerald" },
  caution: { label: "Осторожно / дисперсия", cls: "badge-gold" },
  hypothesis: { label: "Гипотеза", cls: "badge-crimson" }
};

const TIER_META = {
  S: { label: "Тир S", badgeCls: "tier-badge--s", rowCls: "mod-row--s" },
  A: { label: "Тир A", badgeCls: "tier-badge--a", rowCls: "mod-row--a" },
  B: { label: "Тир B", badgeCls: "tier-badge--b", rowCls: "mod-row--b" },
  trap: { label: "Ловушка", badgeCls: "tier-badge--trap", rowCls: "mod-row--trap" }
};

const state = {
  catalog: null,
  dossiers: [],
  idCheatsheet: null,
  categoryMap: new Map(),
  budgetMap: new Map(),
  statusMap: new Map(),
  activeMainTab: "dossiers",
  filters: {
    category: "all",
    budgetTier: "all",
    status: "all",
    query: ""
  },
  activeDossier: null,
  activeSubTab: null,
  activeModFilter: "all",
  modQuery: "",
  activePathId: null,
  csTab: "evergreen",
  csQuery: ""
};

const dom = {};
let toastTimer = null;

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
  if (!str || str.includes("..")) return fallback;
  if (/^\.\/[a-zA-Z0-9._/#?=&%-]+$/.test(str)) {
    return str;
  }
  return fallback;
}

function pluralRu(n, one, few, many) {
  const abs = Math.abs(Number(n) || 0) % 100;
  const last = abs % 10;
  if (abs >= 11 && abs <= 19) return `${n} ${many}`;
  if (last === 1) return `${n} ${one}`;
  if (last >= 2 && last <= 4) return `${n} ${few}`;
  return `${n} ${many}`;
}

function showToast(text) {
  if (!dom.toast) return;
  dom.toast.textContent = text;
  dom.toast.classList.add("is-visible");
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    dom.toast.classList.remove("is-visible");
  }, 1900);
}

async function copyText(text, btn) {
  const value = String(text ?? "").trim();
  if (!value) return;

  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    if (btn) {
      const prev = btn.textContent;
      btn.classList.add("copied");
      btn.textContent = "Скопировано";
      window.setTimeout(() => {
        btn.classList.remove("copied");
        btn.textContent = prev || "Копировать";
      }, 1400);
    }
    showToast(`Скопировано: ${value}`);
  } catch {
    showToast("Не удалось скопировать в буфер");
  }
}

function cacheDom() {
  dom.metaCount = document.getElementById("dos-meta-count");
  dom.metaPatch = document.getElementById("dos-meta-patch");
  dom.mainTabDossiers = document.getElementById("main-tab-dossiers");
  dom.mainTabCheatsheet = document.getElementById("main-tab-cheatsheet");
  dom.mainTabDossiersCount = document.getElementById("main-tab-dossiers-count");

  dom.notFound = document.getElementById("nav-not-found");
  dom.notFoundText = document.getElementById("nav-not-found-text");
  dom.notFoundClose = document.getElementById("nav-not-found-close");
  dom.errorBox = document.getElementById("nav-error");
  dom.errorText = document.getElementById("nav-error-text");
  dom.retryBtn = document.getElementById("nav-retry-btn");

  dom.sectionDossiers = document.getElementById("section-dossiers");
  dom.sectionCheatsheet = document.getElementById("section-cheatsheet");

  dom.showcase = document.getElementById("dos-showcase");
  dom.search = document.getElementById("dos-search");
  dom.budget = document.getElementById("dos-budget");
  dom.status = document.getElementById("dos-status");
  dom.categoryChips = document.getElementById("dos-category-chips");
  dom.count = document.getElementById("dos-count");
  dom.resetFilters = document.getElementById("dos-reset-filters");
  dom.cardGrid = document.getElementById("dos-card-grid");

  dom.detail = document.getElementById("dos-detail");
  dom.backBtn = document.getElementById("dos-back-btn");
  dom.detailCrumb = document.getElementById("dos-detail-crumb");
  dom.detailContent = document.getElementById("dos-detail-content");

  dom.csPatchNote = document.getElementById("cs-patch-note");
  dom.csTabs = Array.from(document.querySelectorAll("[data-cs-tab]"));
  dom.csSearch = document.getElementById("cs-search");
  dom.csSearchClear = document.getElementById("cs-search-clear");
  dom.csBody = document.getElementById("cs-body");

  dom.toast = document.getElementById("copy-toast");
}

function updateUrlState({ tab = "dossiers", itemId = null } = {}) {
  if (typeof window === "undefined" || !window.history || !window.location) return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("recipe");
    if (tab === "cheatsheet") {
      url.searchParams.set("tab", "cheatsheet");
      url.searchParams.delete("item");
    } else {
      url.searchParams.delete("tab");
      if (itemId) {
        url.searchParams.set("item", itemId);
      } else {
        url.searchParams.delete("item");
      }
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
  dom.notFoundText.textContent = `Предмет «${notFoundId}» не найден в каталоге. Выбери нужное досье из списка ниже.`;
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
    dom.categoryChips.innerHTML = [
      `<button class="chip-btn is-active" type="button" data-category="all">Все</button>`,
      ...categories.map(
        (cat) =>
          `<button class="chip-btn" type="button" data-category="${escapeHtml(cat.id)}">${escapeHtml(cat.label)}</button>`
      )
    ].join("");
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
}

function setMainTab(tab, { syncUrl = true } = {}) {
  state.activeMainTab = tab === "cheatsheet" ? "cheatsheet" : "dossiers";
  const isCheatsheet = state.activeMainTab === "cheatsheet";

  if (dom.mainTabDossiers) {
    dom.mainTabDossiers.classList.toggle("is-active", !isCheatsheet);
    dom.mainTabDossiers.setAttribute("aria-selected", String(!isCheatsheet));
  }
  if (dom.mainTabCheatsheet) {
    dom.mainTabCheatsheet.classList.toggle("is-active", isCheatsheet);
    dom.mainTabCheatsheet.setAttribute("aria-selected", String(isCheatsheet));
  }

  if (dom.sectionDossiers) dom.sectionDossiers.hidden = isCheatsheet;
  if (dom.sectionCheatsheet) dom.sectionCheatsheet.hidden = !isCheatsheet;

  if (isCheatsheet) {
    renderCheatsheet();
    if (syncUrl) updateUrlState({ tab: "cheatsheet" });
  } else if (syncUrl) {
    updateUrlState({
      tab: "dossiers",
      itemId: state.activeDossier ? state.activeDossier.id : null
    });
  }
}

/* ==========================================================================
   Section 1A: Dossiers Showcase
   ========================================================================== */
function resetShowcaseFilters() {
  state.filters = { category: "all", budgetTier: "all", status: "all", query: "" };
  if (dom.search) dom.search.value = "";
  if (dom.budget) dom.budget.value = "all";
  if (dom.status) dom.status.value = "all";
  if (dom.categoryChips) {
    dom.categoryChips.querySelectorAll(".chip-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.category === "all");
    });
  }
  renderShowcase();
}

function renderShowcase() {
  if (!dom.cardGrid) return;
  const filtered = filterDossiers(state.dossiers, state.filters);
  const total = state.dossiers.length;

  if (dom.count) {
    dom.count.textContent = `Показано ${pluralRu(filtered.length, "предмет", "предмета", "предметов")} из ${total}`;
  }

  if (filtered.length === 0) {
    dom.cardGrid.innerHTML = `
      <div class="dos-empty-box">
        <p>По выбранным фильтрам ничего не найдено.</p>
        <button class="btn btn-primary btn-sm" type="button" data-action="reset-showcase">Сбросить фильтры</button>
      </div>
    `;
    return;
  }

  dom.cardGrid.innerHTML = filtered
    .map((dossier) => {
      const icon = safeRelativePath(dossier.icon, FALLBACK_ICON);
      const statusMeta = STATUS_BADGES[dossier.status] || { label: dossier.status, cls: "" };
      const catLabel = state.categoryMap.get(dossier.category) || dossier.category;
      const pathCount = Array.isArray(dossier.paths) ? dossier.paths.length : 0;
      const subTabs = Array.isArray(dossier.subTabs) ? dossier.subTabs : [];

      const subTabsHtml =
        subTabs.length > 0
          ? `<div class="dos-card-subtabs">${subTabs
              .map((st) => `<span class="dos-mini-pill">${escapeHtml(st.label)}</span>`)
              .join("")}</div>`
          : "";

      return `
        <button class="dos-card" type="button" data-open-dossier="${escapeHtml(dossier.id)}">
          <div>
            <div class="dos-card-top">
              <span class="inv-slot slot-gold">
                <img src="${escapeHtml(icon)}" alt="${escapeHtml(dossier.titleEn)}" loading="lazy" />
              </span>
              <div class="dos-card-titles">
                <div class="dos-card-title">${escapeHtml(dossier.title)}</div>
                <div class="dos-card-en">${escapeHtml(dossier.titleEn)}</div>
              </div>
            </div>
            <div class="dos-card-badges" style="margin-top:10px;">
              <span class="badge badge-gold">${escapeHtml(dossier.budgetLabel)}</span>
              <span class="badge ${escapeHtml(statusMeta.cls)}">${escapeHtml(statusMeta.label)}</span>
              <span class="badge">${escapeHtml(catLabel)}</span>
            </div>
            <p class="dos-card-summary" style="margin-top:10px;">${escapeHtml(dossier.summary)}</p>
            ${subTabsHtml ? `<div style="margin-top:8px;">${subTabsHtml}</div>` : ""}
          </div>
          <div class="dos-card-foot">
            <span class="num">${escapeHtml(pluralRu(pathCount, "путь крафта", "пути крафта", "путей крафта"))}</span>
            <span>Открыть досье &rarr;</span>
          </div>
        </button>
      `;
    })
    .join("");
}

/* ==========================================================================
   Section 1B: Full Item Dossier v2 View
   ========================================================================== */
function openDossier(dossier, { syncUrl = true } = {}) {
  if (!dossier) return;
  state.activeDossier = dossier;
  const subTabs = Array.isArray(dossier.subTabs) ? dossier.subTabs : [];
  state.activeSubTab = subTabs.length > 0 ? subTabs[0].id : null;
  state.activeModFilter = "all";
  state.modQuery = "";
  const paths = Array.isArray(dossier.paths) ? dossier.paths : [];
  state.activePathId = paths.length > 0 ? paths[0].id : null;

  showNotFoundNotice(null);
  setMainTab("dossiers", { syncUrl: false });

  if (dom.showcase) dom.showcase.hidden = true;
  if (dom.detail) dom.detail.hidden = false;
  if (dom.detailCrumb) {
    const catLabel = state.categoryMap.get(dossier.category) || dossier.category;
    dom.detailCrumb.textContent = `${catLabel} · ${dossier.titleEn}`;
  }

  renderDossierDetail();
  if (syncUrl) updateUrlState({ tab: "dossiers", itemId: dossier.id });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function closeDossier({ syncUrl = true } = {}) {
  state.activeDossier = null;
  if (dom.detail) dom.detail.hidden = true;
  if (dom.showcase) dom.showcase.hidden = false;
  if (syncUrl) updateUrlState({ tab: "dossiers", itemId: null });
}

function renderModRowHtml(mod) {
  const tier = TIER_META[mod.tier] || TIER_META.B;
  const ilvlHtml = mod.ilvl
    ? `<span class="mod-ilvl num">ilvl ${escapeHtml(mod.ilvl)}</span>`
    : "";

  return `
    <li class="mod-row ${escapeHtml(tier.rowCls)}">
      <div class="mod-en-line">
        <span class="mod-en-text">${escapeHtml(mod.en)}</span>
        <span class="mod-en-actions">
          <span class="tier-badge ${escapeHtml(tier.badgeCls)}">${escapeHtml(tier.label)}</span>
          <button
            class="copy-btn"
            type="button"
            data-copy-text="${escapeHtml(mod.en)}"
            title="Скопировать EN-мод в буфер"
          >Копировать</button>
        </span>
      </div>
      <div class="mod-ru-line">
        <span class="mod-ru-text">(${escapeHtml(mod.ru)})</span>
        <span class="mod-who">${escapeHtml(mod.who)}</span>
        ${ilvlHtml}
      </div>
    </li>
  `;
}

function renderModsBlockHtml(dossier) {
  const allMods = Array.isArray(dossier.mods) ? dossier.mods : [];
  const traps = Array.isArray(dossier.traps) ? dossier.traps : [];

  const subTabMods = filterMods(allMods, { subTab: state.activeSubTab, filterMode: "all" });
  const hasCorrupted = subTabMods.some((m) => m.slot === "corrupted");

  if (state.activeModFilter === "corrupted" && !hasCorrupted) {
    state.activeModFilter = "all";
  }

  const countAll = subTabMods.length;
  const countS = subTabMods.filter((m) => m.tier === "S").length;
  const countA = subTabMods.filter((m) => m.tier === "A").length;
  const countPrefix = subTabMods.filter((m) => m.slot === "prefix").length;
  const countSuffix = subTabMods.filter((m) => m.slot === "suffix").length;
  const countCorrupted = subTabMods.filter((m) => m.slot === "corrupted").length;
  const countTraps = traps.length;

  const filtered = filterMods(allMods, {
    subTab: state.activeSubTab,
    filterMode: state.activeModFilter,
    query: state.modQuery
  });

  const prefixes = filtered.filter((m) => m.slot === "prefix");
  const suffixes = filtered.filter((m) => m.slot === "suffix");
  const implicits = filtered.filter((m) => m.slot === "implicit");
  const corrupted = filtered.filter((m) => m.slot === "corrupted");

  const filterPills = [
    { id: "all", label: "Все", count: countAll },
    { id: "S", label: "Тир S", count: countS },
    { id: "A", label: "Тир A", count: countA },
    { id: "prefix", label: "Префиксы", count: countPrefix },
    { id: "suffix", label: "Суффиксы", count: countSuffix }
  ];
  if (hasCorrupted) {
    filterPills.push({ id: "corrupted", label: "Осквернение", count: countCorrupted });
  }
  filterPills.push({ id: "traps", label: "Убрано / Ловушки", count: countTraps });

  const pillsHtml = filterPills
    .map(
      (pill) => `
      <button
        type="button"
        class="filter-pill"
        data-mod-filter="${escapeHtml(pill.id)}"
        aria-pressed="${state.activeModFilter === pill.id ? "true" : "false"}"
      >
        <span>${escapeHtml(pill.label)}</span>
        <span class="pill-count num">${escapeHtml(pill.count)}</span>
      </button>
    `
    )
    .join("");

  let tablesHtml = "";
  if (state.activeModFilter !== "traps") {
    const showPrefixCol = state.activeModFilter !== "suffix" && state.activeModFilter !== "corrupted";
    const showSuffixCol = state.activeModFilter !== "prefix" && state.activeModFilter !== "corrupted";
    const singleCol = (showPrefixCol && !showSuffixCol) || (!showPrefixCol && showSuffixCol);

    if (showPrefixCol || showSuffixCol) {
      const prefixColHtml = showPrefixCol
        ? `
          <div class="mod-col">
            <div class="mod-col-header">
              <span class="mod-col-title">Префиксы (Prefixes)</span>
              <span class="mod-col-badge num">${prefixes.length}</span>
            </div>
            ${
              prefixes.length > 0
                ? `<ul class="mod-list">${prefixes.map(renderModRowHtml).join("")}</ul>`
                : `<div class="empty-state">Нет подходящих префиксов по текущему фильтру.</div>`
            }
          </div>
        `
        : "";

      const suffixColHtml = showSuffixCol
        ? `
          <div class="mod-col">
            <div class="mod-col-header">
              <span class="mod-col-title">Суффиксы (Suffixes)</span>
              <span class="mod-col-badge num">${suffixes.length}</span>
            </div>
            ${
              suffixes.length > 0
                ? `<ul class="mod-list">${suffixes.map(renderModRowHtml).join("")}</ul>`
                : `<div class="empty-state">Нет подходящих суффиксов по текущему фильтру.</div>`
            }
          </div>
        `
        : "";

      tablesHtml += `<div class="mod-columns ${singleCol ? "single-col" : ""}">${prefixColHtml}${suffixColHtml}</div>`;
    }

    if (implicits.length > 0) {
      tablesHtml += `
        <div class="mod-col" style="margin-top:14px;">
          <div class="mod-col-header">
            <span class="mod-col-title">Имплиситы (Implicits)</span>
            <span class="mod-col-badge num">${implicits.length}</span>
          </div>
          <ul class="mod-list">${implicits.map(renderModRowHtml).join("")}</ul>
        </div>
      `;
    }

    if (corrupted.length > 0) {
      tablesHtml += `
        <div class="mod-col mod-col--corrupted">
          <div class="mod-col-header">
            <span class="mod-col-title">Corrupted Enchantments (Осквернение / Vaal)</span>
            <span class="mod-col-badge num">${corrupted.length}</span>
          </div>
          <ul class="mod-list">${corrupted.map(renderModRowHtml).join("")}</ul>
        </div>
      `;
    } else if (state.activeModFilter === "corrupted") {
      tablesHtml += `<div class="empty-state">По запросу нет подходящих модов осквернения.</div>`;
    }
  }

  const trapQuery = normalizeSearch(state.modQuery);
  const filteredTraps = trapQuery
    ? traps.filter((t) => normalizeSearch(`${t.en} ${t.ru} ${t.reason}`).includes(trapQuery))
    : traps;

  const trapsHtml =
    filteredTraps.length > 0
      ? `
        <div class="trap-banner">
          <div class="trap-head">
            <span class="trap-title">Убрано в 1.0.1 и частые ошибки</span>
            <span class="badge badge-crimson num">${filteredTraps.length}</span>
          </div>
          <ul class="trap-list">
            ${filteredTraps
              .map(
                (t) => `
              <li class="trap-item">
                <div class="trap-en">${escapeHtml(t.en)}</div>
                <div class="trap-ru">(${escapeHtml(t.ru)})</div>
                <div class="trap-reason">${escapeHtml(t.reason)}</div>
              </li>
            `
              )
              .join("")}
          </ul>
        </div>
      `
      : state.activeModFilter === "traps"
        ? `<div class="empty-state">Для этого предмета нет записей о ловушках по текущему запросу.</div>`
        : "";

  return `
    <div class="mod-controls">
      <div class="filter-pills" role="group" aria-label="Фильтры таблицы модов">
        ${pillsHtml}
      </div>
      <div class="search-box">
        <input
          id="dos-mod-search"
          class="search-input"
          type="search"
          value="${escapeHtml(state.modQuery)}"
          placeholder="Поиск мода EN / RU / билд..."
          autocomplete="off"
          aria-label="Поиск по модам предмета"
        />
        <button
          id="dos-mod-search-clear"
          class="search-clear ${state.modQuery ? "visible" : ""}"
          type="button"
          aria-label="Очистить поиск модов"
        >&times;</button>
      </div>
    </div>
    ${tablesHtml}
    ${trapsHtml}
  `;
}

function renderTooltipsBlockHtml(dossier) {
  const allTooltips = Array.isArray(dossier.tooltips) ? dossier.tooltips : [];
  const visible = state.activeSubTab
    ? allTooltips.filter((tt) => tt.subTab === state.activeSubTab || tt.subTab === null)
    : allTooltips;

  if (visible.length === 0) {
    return `<div class="empty-state">Нет примеров тултипов для выбранной под-базы.</div>`;
  }

  return `
    <div class="tooltips-grid">
      ${visible
        .map((tt) => {
          const rarityCls =
            tt.rarity === "magic"
              ? "poe-tooltip--magic"
              : tt.rarity === "unique"
                ? "poe-tooltip--unique"
                : "";
          const modsHtml = (Array.isArray(tt.mods) ? tt.mods : [])
            .map(
              (m) => `
              <li class="poe-tip-mod poe-tip-mod--${escapeHtml(m.kind || "explicit")}">
                <span class="poe-tip-mod-en">${escapeHtml(m.en)}</span>
                <span class="poe-tip-mod-ru">(${escapeHtml(m.ru)})</span>
              </li>
            `
            )
            .join("");

          return `
            <article class="poe-tooltip ${rarityCls}">
              <div class="poe-tip-header">
                <div class="poe-tip-name">${escapeHtml(tt.name)}</div>
                <div class="poe-tip-base">${escapeHtml(tt.base)}</div>
              </div>
              <div class="poe-tip-rolebar">
                <span>${escapeHtml(tt.badge)}</span>
                <span class="poe-tip-price num">${escapeHtml(tt.priceHint)}</span>
              </div>
              <div class="poe-tip-body">
                <ul class="poe-tip-mods">${modsHtml}</ul>
              </div>
            </article>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderPathsBlockHtml(dossier) {
  const paths = Array.isArray(dossier.paths) ? dossier.paths : [];
  if (paths.length === 0) {
    return `<div class="empty-state">Пути крафта для этого предмета не указаны.</div>`;
  }

  const activePath = paths.find((p) => p.id === state.activePathId) || paths[0];
  state.activePathId = activePath.id;

  const tabsHtml = paths
    .map(
      (p) => `
      <button
        type="button"
        class="path-tab"
        role="tab"
        data-path-id="${escapeHtml(p.id)}"
        aria-selected="${p.id === activePath.id ? "true" : "false"}"
      >
        <span>${escapeHtml(p.title)}</span>
        <span class="path-tag num">${escapeHtml(p.budgetLabel)}</span>
      </button>
    `
    )
    .join("");

  const statusMeta = STATUS_BADGES[activePath.status] || { label: activePath.status, cls: "" };

  const metricsHtml =
    Array.isArray(activePath.metrics) && activePath.metrics.length > 0
      ? `
        <div class="econ-strip">
          ${activePath.metrics
            .map(
              (m) => `
            <div class="econ-chip">
              <span>${escapeHtml(m.label)}:</span> <strong class="num">${escapeHtml(m.value)}</strong>
            </div>
          `
            )
            .join("")}
        </div>
      `
      : "";

  const stepsHtml = (Array.isArray(activePath.steps) ? activePath.steps : [])
    .map((step) => {
      const icon = safeRelativePath(step.icon, FALLBACK_ICON);
      const costHtml = step.costLabel
        ? `<span class="step-cost-pill num">${escapeHtml(step.costLabel)}</span>`
        : "";
      return `
        <div class="step-card">
          <div class="step-card-top">
            <span class="step-num-pill num">Шаг ${escapeHtml(step.num)}</span>
            ${costHtml}
          </div>
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="inv-slot inv-slot-sm">
              <img src="${escapeHtml(icon)}" alt="${escapeHtml(step.title)}" loading="lazy" />
            </span>
            <div class="step-title">${escapeHtml(step.title)}</div>
          </div>
          <div class="step-detail">${escapeHtml(step.action)}</div>
        </div>
      `;
    })
    .join("");

  const outcomesHtml = (Array.isArray(activePath.outcomes) ? activePath.outcomes : [])
    .map(
      (out) => `
      <div class="outcome-card outcome-card--${escapeHtml(out.tone)}">
        <div class="outcome-label">${escapeHtml(out.label)}</div>
        <div class="outcome-desc">${escapeHtml(out.text)}</div>
      </div>
    `
    )
    .join("");

  return `
    <div class="path-tabs" role="tablist" aria-label="Пути крафта">${tabsHtml}</div>
    <div class="path-panel" role="tabpanel">
      <div class="path-head-row">
        <span class="badge ${escapeHtml(statusMeta.cls)}">${escapeHtml(statusMeta.label)}</span>
        <span class="badge badge-gold num">${escapeHtml(activePath.budgetLabel)}</span>
      </div>
      <p class="path-summary">${escapeHtml(activePath.summary)}</p>
      ${metricsHtml}
      <div class="craft-steps-grid">${stepsHtml}</div>
      <div class="outcomes-title">Исходы и точки решения</div>
      <div class="outcomes-grid">${outcomesHtml}</div>
    </div>
  `;
}

function renderDossierDetail() {
  const dossier = state.activeDossier;
  if (!dossier || !dom.detailContent) return;

  const icon = safeRelativePath(dossier.icon, FALLBACK_ICON);
  const statusMeta = STATUS_BADGES[dossier.status] || { label: dossier.status, cls: "" };
  const catLabel = state.categoryMap.get(dossier.category) || dossier.category;
  const evHref = dossier.evLink ? safeRelativePath(dossier.evLink, "") : "";
  const subTabs = Array.isArray(dossier.subTabs) ? dossier.subTabs : [];
  const activeSubTabObj = subTabs.find((st) => st.id === state.activeSubTab) || null;

  const evBtnHtml = evHref
    ? `<a class="btn btn-emerald btn-sm" href="${escapeHtml(evHref)}">Открыть в EV-калькуляторе &rarr;</a>`
    : "";

  const subTabsHtml =
    subTabs.length > 0
      ? `
        <div class="subtabs-wrap">
          <div class="subtabs-bar" role="tablist" aria-label="Под-базы предмета">
            ${subTabs
              .map((st) => {
                const stIcon = safeRelativePath(st.icon, FALLBACK_ICON);
                const selected = st.id === state.activeSubTab;
                return `
                  <button
                    type="button"
                    class="subtab-btn"
                    role="tab"
                    data-subtab-id="${escapeHtml(st.id)}"
                    aria-selected="${selected ? "true" : "false"}"
                  >
                    <span class="inv-slot inv-slot--xs">
                      <img src="${escapeHtml(stIcon)}" alt="${escapeHtml(st.label)}" loading="lazy" />
                    </span>
                    <span>${escapeHtml(st.label)}</span>
                  </button>
                `;
              })
              .join("")}
          </div>
          ${
            activeSubTabObj
              ? `<div class="subtab-summary">${escapeHtml(activeSubTabObj.summary)}</div>`
              : ""
          }
        </div>
      `
      : "";

  const baseCards = Array.isArray(dossier.bases?.cards) ? dossier.bases.cards : [];
  const recycle = dossier.bases?.recycleCallout || null;
  const recycleHtml = recycle
    ? `
      <div class="reforge-callout">
        <div class="inv-slot-row">
          ${(Array.isArray(recycle.icons) ? recycle.icons : [])
            .map(
              (ic) => `
            <span class="inv-slot inv-slot-sm">
              <img src="${escapeHtml(safeRelativePath(ic, FALLBACK_ICON))}" alt="" loading="lazy" />
            </span>
          `
            )
            .join("")}
        </div>
        <div class="reforge-callout-body">
          <div class="reforge-callout-title">${escapeHtml(recycle.title)}</div>
          <div>${escapeHtml(recycle.text)}</div>
        </div>
      </div>
    `
    : "";

  const farmingRows = (Array.isArray(dossier.farmingSources) ? dossier.farmingSources : [])
    .map((fs) => {
      const fsIcon = safeRelativePath(fs.icon, FALLBACK_ICON);
      return `
        <tr>
          <td>
            <div class="source-res-cell">
              <span class="inv-slot inv-slot-sm">
                <img src="${escapeHtml(fsIcon)}" alt="${escapeHtml(fs.en)}" loading="lazy" />
              </span>
              <div>
                <span class="source-res-en">${escapeHtml(fs.en)}</span>
                <span class="source-res-ru">(${escapeHtml(fs.ru)})</span>
              </div>
            </div>
          </td>
          <td>${escapeHtml(fs.where)}</td>
          <td class="source-verdict">${escapeHtml(fs.advice)}</td>
        </tr>
      `;
    })
    .join("");

  dom.detailContent.innerHTML = `
    <!-- Hero -->
    <section class="dossier-hero">
      <span class="inv-slot inv-slot--hero slot-gold">
        <img src="${escapeHtml(icon)}" alt="${escapeHtml(dossier.titleEn)}" />
      </span>
      <div>
        <div class="hero-meta-row">
          <h2 class="dos-hero-title">${escapeHtml(dossier.title)}</h2>
          <span class="hero-en">${escapeHtml(dossier.titleEn)}</span>
        </div>
        <div class="dos-hero-badges">
          <span class="badge badge-gold">${escapeHtml(dossier.budgetLabel)}</span>
          <span class="badge ${escapeHtml(statusMeta.cls)}">${escapeHtml(statusMeta.label)}</span>
          <span class="badge">${escapeHtml(catLabel)}</span>
          ${evBtnHtml}
        </div>
        <p class="dos-hero-lead">${escapeHtml(dossier.summary)}</p>
      </div>
    </section>

    ${subTabsHtml}

    <!-- Block 1: Bases & Entry -->
    <section class="dos-section" style="margin-top:0;">
      <div class="dos-section-head">
        <h3 class="dos-section-title">
          <span class="section-num">1</span>
          <span>Базы и вход</span>
        </h3>
        <span class="section-hint">Требования к ilvl, базе и переработке</span>
      </div>
      <div class="entry-grid">
        ${baseCards
          .map(
            (card) => `
          <div class="entry-fact">
            <div class="entry-label">${escapeHtml(card.label)}</div>
            <div class="entry-value">${escapeHtml(card.value)}</div>
            <div class="entry-note">${escapeHtml(card.note)}</div>
          </div>
        `
          )
          .join("")}
      </div>
      ${recycleHtml}
    </section>

    <!-- Block 2: Mods & Tiers -->
    <section class="dos-section">
      <div class="dos-section-head">
        <h3 class="dos-section-title">
          <span class="section-num">2</span>
          <span>Что именно ловить и что ценится</span>
        </h3>
        <span class="section-hint">Сначала английское название для торговли, рядом перевод и копирование</span>
      </div>
      <div id="dos-mods-container">${renderModsBlockHtml(dossier)}</div>
    </section>

    <!-- Block 3: PoE 2 Dark Tooltips -->
    <section class="dos-section">
      <div class="dos-section-head">
        <h3 class="dos-section-title">
          <span class="section-num">3</span>
          <span>Примеры в игровом виде (Тултипы PoE 2)</span>
        </h3>
        <span class="section-hint">Ориентиры того, что оставлять и за сколько уходит</span>
      </div>
      <div id="dos-tooltips-container">${renderTooltipsBlockHtml(dossier)}</div>
    </section>

    <!-- Block 4: Craft Paths -->
    <section class="dos-section">
      <div class="dos-section-head">
        <h3 class="dos-section-title">
          <span class="section-num">4</span>
          <span>Пути крафта и вариации развития</span>
        </h3>
        <span class="section-hint">Выбирай маршрут под свой бюджет и риск</span>
      </div>
      <div id="dos-paths-container">${renderPathsBlockHtml(dossier)}</div>
    </section>

    <!-- Block 5: Where to Source Bases & Reagents -->
    <section class="dos-section">
      <div class="dos-section-head">
        <h3 class="dos-section-title">
          <span class="section-num">5</span>
          <span>Где добывать базы и реагенты</span>
        </h3>
        <span class="section-hint">Фармить самому vs покупать на бирже</span>
      </div>
      <div class="source-card">
        <div class="source-table-wrap">
          <table class="source-table">
            <thead>
              <tr>
                <th>Ресурс / База</th>
                <th>Где падает и добывается</th>
                <th>Фармить vs Купить</th>
              </tr>
            </thead>
            <tbody>${farmingRows}</tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Block 6: Evergreen vs League Price Notes -->
    <section class="dos-section">
      <div class="dos-section-head">
        <h3 class="dos-section-title">
          <span class="section-num">6</span>
          <span>Вечная механика vs Цены лиги</span>
        </h3>
        <span class="section-hint">Источники: ${escapeHtml((dossier.sources || []).join(" · "))}</span>
      </div>
      <div class="notes-split-grid">
        <div class="callout callout-emerald">
          <div class="callout-title">Вечная механика (работает в любой лиге)</div>
          <p style="font-size:13.5px;">${escapeHtml(dossier.evergreenNote)}</p>
        </div>
        <div class="callout callout-gold">
          <div class="callout-title">Цены и экономика лиги 1.0.1</div>
          <p style="font-size:13.5px;">${escapeHtml(dossier.leaguePriceNote)}</p>
        </div>
      </div>
    </section>
  `;
}

function rerenderModsOnly() {
  const container = document.getElementById("dos-mods-container");
  if (!container || !state.activeDossier) return;
  const activeEl = document.activeElement;
  const wasSearch = activeEl && activeEl.id === "dos-mod-search";
  const selStart = wasSearch ? activeEl.selectionStart : null;

  container.innerHTML = renderModsBlockHtml(state.activeDossier);

  if (wasSearch) {
    const newInput = document.getElementById("dos-mod-search");
    if (newInput) {
      newInput.focus();
      if (typeof selStart === "number") {
        newInput.setSelectionRange(selStart, selStart);
      }
    }
  }
}

function rerenderPathsOnly() {
  const container = document.getElementById("dos-paths-container");
  if (!container || !state.activeDossier) return;
  container.innerHTML = renderPathsBlockHtml(state.activeDossier);
}

/* ==========================================================================
   Section 2: ID Cheatsheet (3 Seconds)
   ========================================================================== */
function matchesTokens(haystackRaw, tokens) {
  if (tokens.length === 0) return true;
  const hay = normalizeSearch(haystackRaw);
  return tokens.every((t) => hay.includes(t));
}

function renderCheatsheet() {
  const cs = state.idCheatsheet;
  if (!cs || !dom.csBody) return;

  if (dom.csPatchNote) {
    dom.csPatchNote.innerHTML = `
      <div class="callout-title">Памятка по патчу 1.0.1</div>
      <p style="margin:0;">${escapeHtml(cs.patchNote)}</p>
    `;
  }

  dom.csTabs.forEach((btn) => {
    const active = btn.dataset.csTab === state.csTab;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  });

  if (dom.csSearchClear) {
    dom.csSearchClear.classList.toggle("visible", Boolean(state.csQuery));
  }

  const tokens = normalizeSearch(state.csQuery).split(/\s+/).filter(Boolean);

  if (state.csTab === "evergreen") {
    const slots = (Array.isArray(cs.evergreenSlots) ? cs.evergreenSlots : []).filter((s) => {
      const hooksText = (s.hooks || []).map((h) => `${h.en} ${h.ru}`).join(" ");
      return matchesTokens(`${s.slot} ${s.slotEn} ${s.levelCap} ${s.flatRule} ${hooksText} ${s.redFlags}`, tokens);
    });

    if (slots.length === 0) {
      dom.csBody.innerHTML = `
        <div class="dos-empty-box">
          <p>По запросу в вечных правилах ничего не найдено.</p>
          <button class="btn btn-primary btn-sm" type="button" data-action="reset-cs-search">Очистить поиск</button>
        </div>
      `;
      return;
    }

    dom.csBody.innerHTML = `
      <div class="cs-evergreen-grid">
        ${slots
          .map((s) => {
            const icon = safeRelativePath(s.icon, FALLBACK_ICON);
            const hooksHtml = (Array.isArray(s.hooks) ? s.hooks : [])
              .map(
                (h) => `
                <li class="cs-hook-item">
                  <div class="cs-hook-top">
                    <span class="cs-hook-en">${escapeHtml(h.en)}</span>
                    <button
                      class="copy-btn"
                      type="button"
                      data-copy-text="${escapeHtml(h.en)}"
                      title="Скопировать EN-мод"
                    >Копировать</button>
                  </div>
                  <div class="cs-hook-ru">(${escapeHtml(h.ru)})</div>
                </li>
              `
              )
              .join("");

            return `
              <article class="cs-slot-card">
                <div class="cs-slot-head">
                  <span class="inv-slot slot-gold">
                    <img src="${escapeHtml(icon)}" alt="${escapeHtml(s.slotEn)}" loading="lazy" />
                  </span>
                  <div>
                    <div class="cs-slot-title">${escapeHtml(s.slot)}</div>
                    <div class="cs-slot-en">${escapeHtml(s.slotEn)}</div>
                  </div>
                </div>
                <div class="cs-slot-rules">
                  <div class="cs-rule-pill"><strong>Потолок +Level:</strong> ${escapeHtml(s.levelCap)}</div>
                  <div class="cs-rule-pill"><strong>Flat Phys / Ele:</strong> ${escapeHtml(s.flatRule)}</div>
                </div>
                <ul class="cs-hooks-list">${hooksHtml}</ul>
                <div class="cs-redflag"><strong>В мусор / красные флаги:</strong> ${escapeHtml(s.redFlags)}</div>
              </article>
            `;
          })
          .join("")}
      </div>
    `;
    return;
  }

  if (state.csTab === "league") {
    const meta = cs.leagueMeta || {};
    const hotBases = (Array.isArray(meta.hotBases) ? meta.hotBases : []).filter((b) =>
      matchesTokens(`${b.base} ${b.why}`, tokens)
    );
    const topBuilds = (Array.isArray(meta.topBuilds) ? meta.topBuilds : []).filter((b) =>
      matchesTokens(`${b.name} ${b.demand}`, tokens)
    );
    const skipList = (Array.isArray(meta.skipList) ? meta.skipList : []).filter((item) =>
      matchesTokens(item, tokens)
    );

    if (hotBases.length === 0 && topBuilds.length === 0 && skipList.length === 0) {
      dom.csBody.innerHTML = `
        <div class="dos-empty-box">
          <p>По запросу в мете лиги 1.0.1 ничего не найдено.</p>
          <button class="btn btn-primary btn-sm" type="button" data-action="reset-cs-search">Очистить поиск</button>
        </div>
      `;
      return;
    }

    dom.csBody.innerHTML = `
      <div class="cs-league-section">
        <div style="margin-bottom:12px;">
          <span class="badge badge-gold">Лига: ${escapeHtml(meta.league || "1.0.1 Conquerors of Wraeclast")}</span>
        </div>
        ${
          hotBases.length > 0
            ? `
            <h3>Востребованные базы лиги (проверять в первую очередь)</h3>
            <div class="cs-hotbases-grid">
              ${hotBases
                .map(
                  (hb) => `
                <div class="cs-hotbase-card">
                  <span class="inv-slot inv-slot-sm slot-gold">
                    <img src="${escapeHtml(safeRelativePath(hb.icon, FALLBACK_ICON))}" alt="${escapeHtml(hb.base)}" loading="lazy" />
                  </span>
                  <div>
                    <div class="cs-hotbase-name">${escapeHtml(hb.base)}</div>
                    <div class="cs-hotbase-why">${escapeHtml(hb.why)}</div>
                  </div>
                </div>
              `
                )
                .join("")}
            </div>
          `
            : ""
        }
      </div>

      ${
        topBuilds.length > 0
          ? `
          <div class="cs-league-section">
            <h3>Топ-архетипы ладдера и на что они тратят Divine</h3>
            <div class="cs-builds-grid">
              ${topBuilds
                .map(
                  (tb) => `
                <div class="cs-build-card">
                  <div class="cs-build-name">${escapeHtml(tb.name)}</div>
                  <div class="cs-build-demand">${escapeHtml(tb.demand)}</div>
                </div>
              `
                )
                .join("")}
            </div>
          </div>
        `
          : ""
      }

      ${
        skipList.length > 0
          ? `
          <div class="callout callout-crimson">
            <div class="callout-title">Что смело пропускать к 20-му дню лиги</div>
            <ul class="cs-skip-list">
              ${skipList.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
            </ul>
          </div>
        `
          : ""
      }
    `;
    return;
  }

  // corrections101
  const corrections = (Array.isArray(cs.corrections101) ? cs.corrections101 : []).filter((c) =>
    matchesTokens(`${c.slot} ${c.title} ${c.detail}`, tokens)
  );

  if (corrections.length === 0) {
    dom.csBody.innerHTML = `
      <div class="dos-empty-box">
        <p>По запросу в поправках 1.0.1 ничего не найдено.</p>
        <button class="btn btn-primary btn-sm" type="button" data-action="reset-cs-search">Очистить поиск</button>
      </div>
    `;
    return;
  }

  dom.csBody.innerHTML = `
    <div class="cs-corrections-grid">
      ${corrections
        .map(
          (c) => `
        <article class="cs-correction-card">
          <span class="badge badge-crimson">${escapeHtml(c.slot)}</span>
          <h3 class="cs-correction-title">${escapeHtml(c.title)}</h3>
          <p class="cs-correction-detail">${escapeHtml(c.detail)}</p>
        </article>
      `
        )
        .join("")}
    </div>
  `;
}

/* ==========================================================================
   Events & Data Loading
   ========================================================================== */
function bindEvents() {
  if (dom.mainTabDossiers) {
    dom.mainTabDossiers.addEventListener("click", () => setMainTab("dossiers"));
  }
  if (dom.mainTabCheatsheet) {
    dom.mainTabCheatsheet.addEventListener("click", () => setMainTab("cheatsheet"));
  }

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
    dom.categoryChips.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-category]");
      if (!btn) return;
      state.filters.category = btn.dataset.category || "all";
      dom.categoryChips.querySelectorAll(".chip-btn").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderShowcase();
    });
  }
  if (dom.resetFilters) {
    dom.resetFilters.addEventListener("click", resetShowcaseFilters);
  }

  if (dom.cardGrid) {
    dom.cardGrid.addEventListener("click", (ev) => {
      const resetBtn = ev.target.closest('[data-action="reset-showcase"]');
      if (resetBtn) {
        resetShowcaseFilters();
        return;
      }
      const card = ev.target.closest("[data-open-dossier]");
      if (!card) return;
      const found = state.dossiers.find((d) => d.id === card.dataset.openDossier);
      if (found) openDossier(found);
    });
  }

  if (dom.backBtn) {
    dom.backBtn.addEventListener("click", () => closeDossier());
  }

  if (dom.detailContent) {
    dom.detailContent.addEventListener("click", (ev) => {
      const copyBtn = ev.target.closest("[data-copy-text]");
      if (copyBtn) {
        copyText(copyBtn.dataset.copyText, copyBtn);
        return;
      }

      const subTabBtn = ev.target.closest("[data-subtab-id]");
      if (subTabBtn && state.activeDossier) {
        const nextId = subTabBtn.dataset.subtabId;
        if (nextId && nextId !== state.activeSubTab) {
          state.activeSubTab = nextId;
          renderDossierDetail();
        }
        return;
      }

      const modFilterBtn = ev.target.closest("[data-mod-filter]");
      if (modFilterBtn) {
        state.activeModFilter = modFilterBtn.dataset.modFilter || "all";
        rerenderModsOnly();
        return;
      }

      const clearBtn = ev.target.closest("#dos-mod-search-clear");
      if (clearBtn) {
        state.modQuery = "";
        rerenderModsOnly();
        return;
      }

      const pathTabBtn = ev.target.closest("[data-path-id]");
      if (pathTabBtn) {
        state.activePathId = pathTabBtn.dataset.pathId;
        rerenderPathsOnly();
      }
    });

    dom.detailContent.addEventListener("input", (ev) => {
      if (ev.target && ev.target.id === "dos-mod-search") {
        state.modQuery = ev.target.value;
        rerenderModsOnly();
      }
    });
  }

  // Section 2: Cheatsheet events
  dom.csTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.csTab = btn.dataset.csTab || "evergreen";
      renderCheatsheet();
    });
  });

  if (dom.csSearch) {
    dom.csSearch.addEventListener("input", () => {
      state.csQuery = dom.csSearch.value;
      renderCheatsheet();
    });
  }
  if (dom.csSearchClear) {
    dom.csSearchClear.addEventListener("click", () => {
      state.csQuery = "";
      if (dom.csSearch) dom.csSearch.value = "";
      renderCheatsheet();
    });
  }
  if (dom.csBody) {
    dom.csBody.addEventListener("click", (ev) => {
      const copyBtn = ev.target.closest("[data-copy-text]");
      if (copyBtn) {
        copyText(copyBtn.dataset.copyText, copyBtn);
        return;
      }
      const resetBtn = ev.target.closest('[data-action="reset-cs-search"]');
      if (resetBtn) {
        state.csQuery = "";
        if (dom.csSearch) dom.csSearch.value = "";
        renderCheatsheet();
      }
    });
  }
}

async function loadCatalog() {
  if (dom.errorBox) dom.errorBox.hidden = true;
  if (dom.count) dom.count.textContent = "Загрузка каталога...";

  try {
    const response = await fetch(DATA_URL, { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    if (!data || !Array.isArray(data.dossiers) || !data.idCheatsheet) {
      throw new Error("Некорректный формат data/dossiers.json");
    }

    state.catalog = data;
    state.dossiers = data.dossiers;
    state.idCheatsheet = data.idCheatsheet;

    const dCount = Number(data.meta?.dossierCount) || state.dossiers.length;
    const pCount =
      Number(data.meta?.pathCount) ||
      state.dossiers.reduce((sum, d) => sum + (Array.isArray(d.paths) ? d.paths.length : 0), 0);
    const summaryLabel = `${pluralRu(dCount, "предмет", "предмета", "предметов")} · ${pluralRu(pCount, "путь", "пути", "путей")}`;

    if (dom.metaCount) dom.metaCount.textContent = summaryLabel;
    if (dom.mainTabDossiersCount) dom.mainTabDossiersCount.textContent = summaryLabel;
    if (dom.metaPatch && data.meta?.patch) {
      dom.metaPatch.textContent = `Патч ${data.meta.patch}`;
    }

    populateCatalogControls(data);
    renderShowcase();

    const resolved = resolveDossierLink(state.dossiers, window.location.search);
    if (resolved.notFoundId) {
      showNotFoundNotice(resolved.notFoundId);
      setMainTab("dossiers", { syncUrl: false });
    } else if (resolved.dossier) {
      openDossier(resolved.dossier, { syncUrl: true });
    } else if (resolved.tab === "cheatsheet") {
      setMainTab("cheatsheet", { syncUrl: false });
    } else {
      setMainTab("dossiers", { syncUrl: false });
    }
  } catch (err) {
    if (dom.errorBox) dom.errorBox.hidden = false;
    if (dom.errorText) {
      dom.errorText.textContent = `Ошибка загрузки ./data/dossiers.json (${err?.message || "сеть недоступна"}).`;
    }
    if (dom.count) dom.count.textContent = "Каталог не загружен";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  cacheDom();
  bindEvents();
  loadCatalog();
});
