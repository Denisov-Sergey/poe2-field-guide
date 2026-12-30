/* Interactive Atlas Trees Tabs and 3x12 Atlas Masters Viewer */
(function () {
  "use strict";

  const MASTERS_DATA = {
    hilda: {
      name: "Хильда (Hilda)",
      buildSummary: "Готовая сборка (Ритуал + Таблички + Abyss/Delirium): Сезон размножения, Древние письмена (+8% за каждый тип плиток = +24% на 3 типах и +32% в городе!), Могучая добыча, Основательная облава.",
      nodes: [
        { ru: "Сезон размножения", en: "Breeding Season", pick: true, effect: "+15% количества редких монстров; редкие монстры с увеличенным на 25% шансом обладают свойствами" },
        { ru: "Могучая добыча", en: "Mighty Prey", pick: true, effect: "25% шанс улучшить боссов карт до могущественных боссов карт" },
        { ru: "Заразная падаль", en: "Contagious Carrion", pick: false, effect: "Сущности с 25% шансом переходят на случайного уникального монстра при убийстве монстра Сущности" },
        { ru: "Опасная игра", en: "Dangerous Game", pick: false, effect: "Бродячие изгнанники с 20% шансом сбегают на соседнюю карту и улучшают снаряжение" },
        { ru: "Пожиратели душ", en: "Soul Eaters", pick: false, effect: "Боссы карты получают +2% эффективности за каждые 100 уровней угрозы убитых монстров" },
        { ru: "Воля Дриохт", en: "Will of the Draíocht", pick: false, effect: "Духи азмири не могут вселяться в редких монстров" },
        { ru: "Зов духов", en: "Call of the Spirits", pick: false, effect: "Одержимые уникальные монстры с 0.5% шансом за усиление выпускают духов при смерти" },
        { ru: "Древние письмена", en: "Ancient Inscriptions", pick: true, effect: "+8% усиления добавленных свойств на плитках за каждый тип плиток на области карты (+24% / +32%)" },
        { ru: "Смертоносная адаптация", en: "Lethal Adaptation", pick: false, effect: "+40% эффективности уникальных монстров со свойствами" },
        { ru: "Основательная облава", en: "Patient Battue", pick: true, effect: "25% шанс заменить 1 редкого монстра случайным боссом карты; 5% шанс заменить 3 дополнительных" },
        { ru: "Потрошение и снятие шкур", en: "Gutting and Skinning", pick: false, effect: "Верховных боссов можно обобрать (5% шанс доп. уника); 1% шанс обобрать уникальных монстров" },
        { ru: "Захваченные территории", en: "Claimed Territories", pick: false, effect: "Влияние и Владения Повелителя с 45% шансом добавляют вдвое больше контента" }
      ]
    },
    doryani: {
      name: "Дориани (Doryani)",
      buildSummary: "Готовая сборка (Жирные карты и терраформинг в города): Эволюционное давление, Остатки величия, Скрытые закономерности, Голова змеи (или Сшивание плоти для безопасности).",
      nodes: [
        { ru: "Сшивание плоти", en: "Stitch the Flesh", pick: false, effect: "На картах можно дополнительно возродиться, максимум 6 раз" },
        { ru: "Архаичная порча", en: "Archaic Corruption", pick: false, effect: "13% шанс осквернить Сущности ещё раз; монстры из Сущностей оскверняются" },
        { ru: "Эволюционное давление", en: "Evolutionary Pressure", pick: true, effect: "За каждое свойство карты: +1% редкости, +2% эффективности монстров, +3% шанса свойств у редких" },
        { ru: "Улучшенная калибровка", en: "Improved Calibration", pick: false, effect: "+25% больше эффекта префиксов или +25% больше эффекта суффиксов путевых камней" },
        { ru: "Отключённые предохранители", en: "Disengaged Safeties", pick: false, effect: "Области карты заражены (Irradiated)" },
        { ru: "Тщательное снабжение", en: "Careful Procurement", pick: false, effect: "Группы волшебных монстров с 35% шансом обладают дополнительным свойством" },
        { ru: "Неустойчивое соединение", en: "Volatile Connection", pick: false, effect: "Области с 15% шансом будут очищены или осквернены" },
        { ru: "Механические стражи", en: "Mechanical Guardians", pick: false, effect: "Неуникальные ларцы охраняются конструктом; +2% количества предметов за свойство" },
        { ru: "Скрытые закономерности", en: "Hidden Patterns", pick: true, effect: "10% шанс при завершении карты сделать ближайшие карты доступными" },
        { ru: "Запруживание реки", en: "Dam the River", pick: false, effect: "Духи азмири вселяются только при максимальном усилении (+100% power при убийстве)" },
        { ru: "Остатки величия", en: "Remnants of Greatness", pick: true, effect: "Боссы карты с 20% шансом охраняют терраформер Предтеч для смены биома ближайших карт" },
        { ru: "Голова змеи", en: "Head of the Snake", pick: true, effect: "25% шанс доп. уника с верховных боссов; без возрождения; могучие боссы с 5% шансом раскрывают цитадель" }
      ]
    },
    jado: {
      name: "Джадо (Jado)",
      buildSummary: "Готовая сборка (Exceptional-базы 2S/3S и династические камни): Частичный перевод, Долгие дни, Внимательная оценка (+50% исключительных предметов), Нерасказанные истории.",
      nodes: [
        { ru: "Искатели кладов", en: "Trove Seekers", pick: false, effect: "+100% количества редких сундуков; +100% шанса уникальных ларцов" },
        { ru: "Не в тех руках", en: "In The Wrong Hands", pick: false, effect: "Из могучих боссов карт выпадает дополнительный уникальный предмет" },
        { ru: "Неожиданные задания", en: "Unexpected Missions", pick: false, effect: "Осквернённые путевые камни открывают карты с 1 доп. свойством и случайную область" },
        { ru: "Непредвиденные угрозы", en: "Unforeseen Threats", pick: false, effect: "5% шанс при завершении карты раскрыть ближайшую аномальную карту" },
        { ru: "Загадочные дары", en: "Mysterious Gifts", pick: false, effect: "Cryptic Key: 5% шанс с редких монстров ларцов, 1% шанс с уникальных монстров" },
        { ru: "Секреты Азмири", en: "Secrets of the Azmeri", pick: false, effect: "Убийство одержимого монстра даёт бафф духа; -50% макс. усиления духов" },
        { ru: "Частичный перевод", en: "Partial Translations", pick: true, effect: "Случайное усиление добавленных свойств на плитках от 0% до 40%" },
        { ru: "Украденные реликвии", en: "Stolen Relics", pick: false, effect: "Уникальные ларцы могут оказаться Наследием Ордена с ключом Реликвария" },
        { ru: "Долгие дни", en: "Long Days", pick: true, effect: "На 20% больше шанса появления случайного дополнительного контента" },
        { ru: "Внимательная оценка", en: "Keen Appraisal", pick: true, effect: "+50% количества находимых исключительных (Exceptional 2S/3S) предметов" },
        { ru: "Нерасказанные истории", en: "Untold Histories", pick: true, effect: "+35% шанса найти династические камни поддержки; +50% шанс с верховных боссов" },
        { ru: "Древняя активность", en: "Ancient Activations", pick: false, effect: "Могучие боссы с 5% шансом добавляют древнее свойство на ближайшую карту" }
      ]
    }
  };

  function renderMaster(key) {
    const container = document.getElementById("master-panel-container");
    const master = MASTERS_DATA[key];
    if (!container || !master) return;

    const cardsHtml = master.nodes
      .map(function (n) {
        return (
          '<div class="master-node ' + (n.pick ? "is-pick" : "") + '">' +
          '<div class="master-node-title">' + (n.pick ? "&#10003; " : "") + n.ru + "</div>" +
          '<div class="master-node-en">' + n.en + "</div>" +
          "<div>" + n.effect + "</div>" +
          "</div>"
        );
      })
      .join("");

    container.innerHTML =
      '<div class="paper-card-strong">' +
      '<div class="callout callout-emerald" style="margin-bottom:14px;">' +
      '<div class="callout-title">' + master.name + " &mdash; рекомендуемые 4 очка</div>" +
      '<p style="font-size:13.5px;">' + master.buildSummary + "</p>" +
      "</div>" +
      '<div class="master-grid">' + cardsHtml + "</div>" +
      "</div>";
  }

  document.addEventListener("DOMContentLoaded", function () {
    // Atlas tree tabs
    const atlasBtns = document.querySelectorAll("[data-atlas-tab]");
    const atlasPanels = document.querySelectorAll("[data-atlas-panel]");
    atlasBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        const target = btn.getAttribute("data-atlas-tab");
        atlasBtns.forEach(function (b) {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", String(active));
        });
        atlasPanels.forEach(function (p) {
          p.classList.toggle("is-active", p.getAttribute("data-atlas-panel") === target);
        });
      });
    });

    // Masters tabs
    const masterBtns = document.querySelectorAll("[data-master-tab]");
    masterBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        const target = btn.getAttribute("data-master-tab");
        masterBtns.forEach(function (b) {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", String(active));
        });
        renderMaster(target);
      });
    });

    renderMaster("hilda");
  });
})();
