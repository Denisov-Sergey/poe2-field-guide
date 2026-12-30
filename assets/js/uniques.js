/* Fast Client-Side Search, Tier/Slot Filtering, and Sorting for 152 PoE 2 Uniques */
(function () {
  "use strict";

  let allItems = [];
  let activeTier = "all";

  const TIER_LABELS = {
    jackpot: { text: "Джекпот 10+ Div", cls: "badge-gold" },
    mid: { text: "3–10 Div", cls: "badge-emerald" },
    good: { text: "1–3 Div", cls: "" },
    bread: { text: "0.4–1 Div", cls: "" }
  };

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function cleanSlot(slot) {
    return String(slot || "Other").replace(/^\[|\]$/g, "");
  }

  function populateSlots(items) {
    const slotSelect = document.getElementById("uniques-slot");
    if (!slotSelect) return;
    const slots = Array.from(new Set(items.map(function (it) { return cleanSlot(it.slot); }))).sort();
    slots.forEach(function (s) {
      const opt = document.createElement("option");
      opt.value = s;
      opt.textContent = s;
      slotSelect.appendChild(opt);
    });
  }

  function renderList() {
    const grid = document.getElementById("uniques-grid");
    const countEl = document.getElementById("uniques-count");
    const searchEl = document.getElementById("uniques-search");
    const slotEl = document.getElementById("uniques-slot");
    const sortEl = document.getElementById("uniques-sort");
    if (!grid || !countEl) return;

    const query = (searchEl ? searchEl.value : "").trim().toLowerCase();
    const slotVal = slotEl ? slotEl.value : "all";
    const sortVal = sortEl ? sortEl.value : "price-desc";

    const filtered = allItems.filter(function (it) {
      if (activeTier === "boss") {
        if (it.isGlobalOrRitual !== false) return false;
      } else if (activeTier !== "all") {
        if (it.tier !== activeTier) return false;
      }

      if (slotVal !== "all" && cleanSlot(it.slot) !== slotVal) {
        return false;
      }

      if (query) {
        const hay = [
          it.nameRu,
          it.nameEn,
          it.baseRu,
          it.baseEn,
          it.slot,
          it.source,
          it.whyValuable
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    filtered.sort(function (a, b) {
      if (sortVal === "price-asc") {
        return (a.priceDivine || 0) - (b.priceDivine || 0);
      }
      if (sortVal === "name-asc") {
        return String(a.nameEn || "").localeCompare(String(b.nameEn || ""));
      }
      return (b.priceDivine || 0) - (a.priceDivine || 0);
    });

    countEl.textContent = "Показано " + filtered.length + " из " + allItems.length + " уников";

    if (filtered.length === 0) {
      grid.innerHTML =
        '<div class="paper-card" style="grid-column:1 / -1;text-align:center;padding:28px;">' +
        "<strong>Ничего не найдено</strong><br>" +
        '<span style="color:var(--ink-muted);font-size:13.5px;">Попробуй очистить строку поиска или переключить фильтр тира.</span>' +
        "</div>";
      return;
    }

    const html = filtered
      .map(function (it) {
        const tierInfo = TIER_LABELS[it.tier] || { text: it.tier || "", cls: "" };
        const isBoss = it.isGlobalOrRitual === false;
        const slotCls = it.tier === "jackpot" ? "slot-gold" : (isBoss ? "slot-crimson" : "");
        const priceDiv = Number(it.priceDivine || 0);
        const priceChaos = Math.round(Number(it.priceChaos || 0));
        const imgSrc = it.iconDataUri || "./assets/icons/divine.png";

        return (
          '<article class="unique-card ' + (it.tier === "jackpot" ? "tier-jackpot" : "") + '">' +
          '<span class="inv-slot inv-slot-lg ' + slotCls + '">' +
          '<img src="' + imgSrc + '" alt="' + escapeHtml(it.nameEn) + '" loading="lazy" />' +
          "</span>" +
          '<div class="unique-card-body">' +
          '<div class="unique-card-top">' +
          "<div>" +
          '<div class="unique-name-ru">' + escapeHtml(it.nameRu || it.nameEn) + "</div>" +
          '<div class="unique-name-en">' + escapeHtml(it.nameEn) + " &middot; " + escapeHtml(it.baseEn || it.baseRu) + "</div>" +
          "</div>" +
          '<div class="unique-price">' +
          '<div class="unique-price-div num">' + (priceDiv >= 10 ? priceDiv.toFixed(1) : priceDiv.toFixed(2)) + " Div</div>" +
          '<div class="unique-price-sub num">~' + priceChaos + "c &middot; " + (it.listingCount || 0) + " лотов</div>" +
          "</div>" +
          "</div>" +
          '<p class="unique-why">' + escapeHtml(it.whyValuable || "Проверять актуальные роллы на Trade 2.") + "</p>" +
          '<div class="unique-tags">' +
          '<span class="badge ' + tierInfo.cls + '">' + escapeHtml(tierInfo.text) + "</span>" +
          '<span class="badge">' + escapeHtml(cleanSlot(it.slot)) + "</span>" +
          '<span class="badge ' + (isBoss ? "badge-crimson" : "badge-emerald") + '">' + escapeHtml(it.source || "Карты / Ритуал") + "</span>" +
          "</div>" +
          "</div>" +
          "</article>"
        );
      })
      .join("");

    grid.innerHTML = html;
  }

  document.addEventListener("DOMContentLoaded", function () {
    const searchEl = document.getElementById("uniques-search");
    const slotEl = document.getElementById("uniques-slot");
    const sortEl = document.getElementById("uniques-sort");
    const resetEl = document.getElementById("uniques-reset");
    const tierBtns = document.querySelectorAll("[data-tier-filter]");

    if (searchEl) searchEl.addEventListener("input", renderList);
    if (slotEl) slotEl.addEventListener("change", renderList);
    if (sortEl) sortEl.addEventListener("change", renderList);

    tierBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeTier = btn.getAttribute("data-tier-filter") || "all";
        tierBtns.forEach(function (b) {
          b.classList.toggle("is-active", b === btn);
        });
        renderList();
      });
    });

    if (resetEl) {
      resetEl.addEventListener("click", function () {
        activeTier = "all";
        if (searchEl) searchEl.value = "";
        if (slotEl) slotEl.value = "all";
        if (sortEl) sortEl.value = "price-desc";
        tierBtns.forEach(function (b) {
          b.classList.toggle("is-active", b.getAttribute("data-tier-filter") === "all");
        });
        renderList();
      });
    }

    fetch("./data/uniques.json")
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (data) {
        allItems = Array.isArray(data.items) ? data.items : [];
        populateSlots(allItems);
        renderList();
      })
      .catch(function (err) {
        const countEl = document.getElementById("uniques-count");
        if (countEl) {
          countEl.textContent = "Ошибка загрузки data/uniques.json: " + err.message;
        }
      });
  });
})();
