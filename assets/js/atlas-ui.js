import {
  ATLAS_STORAGE_KEY,
  buildEdgeSvgPath,
  findShortestPath,
  removeNodeKeepingConnected,
  getBuildProgressState,
  searchTreeNodes,
  normalizePersistedAtlasState
} from "./atlas-engine.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const MASTERS_STORAGE_KEY = "poe2_fg_masters_v1";

const NODE_VISUAL = {
  keystone: { iconR: 46, frameSize: 114, badgeOffset: 44 },
  notable: { iconR: 35, frameSize: 86, badgeOffset: 34 },
  start: { iconR: 36, frameSize: 98, badgeOffset: 38 },
  small: { iconR: 22, frameSize: 54, badgeOffset: 24 }
};

const KIND_LABELS_RU = {
  keystone: "Ключевая",
  notable: "Значимая",
  small: "Малая",
  start: "Старт"
};

const TREE_ORDER = ["global", "ritual", "abyss", "incursion", "breach", "delirium", "expedition"];

const MASTERS_DATA = [
  { master: "Hilda", masterRu: "Хильда", row: 1, nameEn: "Breeding Season", nameRu: "Сезон размножения", statsEn: ["15% increased Rare Monsters", "Rare Monsters have 25% increased chance of Monster Modifiers"], statsRu: ["15% увеличение количества редких монстров", "Редкие монстры с увеличенным на 25% шансом могут обладать свойствами"] },
  { master: "Hilda", masterRu: "Хильда", row: 1, nameEn: "Mighty Prey", nameRu: "Могучая добыча", statsEn: ["25% chance to upgrade Map Bosses to Powerful Map Bosses"], statsRu: ["25% шанс улучшить боссов карт до могущественных боссов карт"] },
  { master: "Hilda", masterRu: "Хильда", row: 1, nameEn: "Contagious Carrion", nameRu: "Заразная падаль", statsEn: ["Essences have 25% chance to transfer to a random Unique Monster when the Essence Monster is slain"], statsRu: ["Сущности с 25% шансом могут перейти на случайного уникального монстра при убийстве монстра Сущности"] },
  { master: "Hilda", masterRu: "Хильда", row: 2, nameEn: "Dangerous Game", nameRu: "Опасная игра", statsEn: ["Rogue Exiles have 20% chance to Flee to an adjacent Map and upgrade their Equipment"], statsRu: ["Бродячие изгнанники с 20% шансом могут сбежать на соседнюю карту и улучшить свое снаряжение"] },
  { master: "Hilda", masterRu: "Хильда", row: 2, nameEn: "Soul Eaters", nameRu: "Пожиратели душ", statsEn: ["Map Bosses have 2% increased Effectiveness per 100 Power of Monsters slain in the Area"], statsRu: ["Боссы карты имеют 2% увеличение эффективности за каждые 100 уровней угрозы убитых в области монстров"] },
  { master: "Hilda", masterRu: "Хильда", row: 2, nameEn: "Will of the Draíocht", nameRu: "Воля Дриохт", statsEn: ["Azmeri Spirits cannot Possess Rare Monsters"], statsRu: ["Духи азмири не могут вселяться в редких монстров"] },
  { master: "Hilda", masterRu: "Хильда", row: 3, nameEn: "Call of the Spirits", nameRu: "Зов духов", statsEn: ["Possessed Unique Monsters have 0.5% chance per empowerment to Release Spirits on death"], statsRu: ["Одержимые уникальные монстры с 0.5% шансом могут выпустить духов при смерти"] },
  { master: "Hilda", masterRu: "Хильда", row: 3, nameEn: "Ancient Inscriptions", nameRu: "Древние письмена", statsEn: ["8% increased effect of Explicit Modifiers on Tablets for each type of Tablet affecting Map area"], statsRu: ["8% усиление эффекта добавленных свойств на плитках за каждый тип действующих на область карты плиток"] },
  { master: "Hilda", masterRu: "Хильда", row: 3, nameEn: "Lethal Adaptation", nameRu: "Смертоносная адаптация", statsEn: ["40% increased Effectiveness of Unique Monsters with Modifiers"], statsRu: ["40% увеличение эффективности уникальных монстров со свойствами"] },
  { master: "Hilda", masterRu: "Хильда", row: 4, nameEn: "Patient Battue", nameRu: "Основательная облава", statsEn: ["25% chance 1 Rare Monster is replaced by a random Map Boss", "5% chance 3 additional Rare Monsters are replaced by a random Map Boss"], statsRu: ["1 редкий монстр с 25% шансом заменяется случайным боссом карты", "3 редких монстра с 5% шансом будут заменены на случайного босса карты"] },
  { master: "Hilda", masterRu: "Хильда", row: 4, nameEn: "Gutting and Skinning", nameRu: "Потрошение и снятие шкур", statsEn: ["Pinnacle Bosses may be scavenged for 5% chance to drop an additional Unique item", "1% chance Unique Monsters may be scavenged for a Unique item"], statsRu: ["Верховных боссов можно обобрать и с 5% шансом получить дополнительный уникальный предмет", "1% шанс обобрать уникальных монстров и получить уникальный предмет"] },
  { master: "Hilda", masterRu: "Хильда", row: 4, nameEn: "Claimed Territories", nameRu: "Захваченные территории", statsEn: ["Overlord's Influence and Overlord's Domain Atlas Passive Skills have 45% chance to add twice as much content"], statsRu: ["Пассивные умения Атласа Влияние Повелителя и Владения Повелителя с 45% шансом могут добавить двойное количество контента"] },

  { master: "Doryani", masterRu: "Дориани", row: 1, nameEn: "Stitch the Flesh", nameRu: "Сшивание плоти", statsEn: ["Your Maps have an additional Revival, up to 6"], statsRu: ["На ваших картах можно дополнительно возродиться, максимум 6 раз"] },
  { master: "Doryani", masterRu: "Дориани", row: 1, nameEn: "Archaic Corruption", nameRu: "Архаичная порча", statsEn: ["13% chance when Corrupting Essences to Corrupt them an additional time", "Monsters released from Essences are Corrupted"], statsRu: ["13% шанс при осквернении Сущностей осквернить их еще раз", "Освобождаемые из Сущностей монстры оскверняются"] },
  { master: "Doryani", masterRu: "Дориани", row: 1, nameEn: "Evolutionary Pressure", nameRu: "Эволюционное давление", statsEn: ["1% increased Rarity of Items Dropped by Monsters per Explicit Modifier on the Map", "2% increased Effectiveness of Monsters per Explicit Modifier on the Map", "Rare Monsters have a 3% increased chance of Monster Modifiers per Explicit Modifier on the Map"], statsRu: ["1% увеличение редкости выпадающих из монстров предметов за каждое дополнительное свойство на карте", "2% увеличение эффективности монстров за каждое добавленное свойство на карте", "Редкие монстры с увеличенным на 3% шансом могут обладать свойствами за каждое добавленное свойство на карте"] },
  { master: "Doryani", masterRu: "Дориани", row: 2, nameEn: "Improved Calibration", nameRu: "Улучшенная калибровка", statsEn: ["Waystones have 25% more effect of Prefix Modifiers or 25% more effect of Suffix Modifiers when opening Maps"], statsRu: ["На 25% больше эффекта свойств-префиксов или на 25% больше эффекта свойств-суффиксов путевых камней при открытии карт"] },
  { master: "Doryani", masterRu: "Дориани", row: 2, nameEn: "Disengaged Safeties", nameRu: "Отключённые предохранители", statsEn: ["Map Areas are Irradiated"], statsRu: ["Области карты заражены"] },
  { master: "Doryani", masterRu: "Дориани", row: 2, nameEn: "Careful Procurement", nameRu: "Тщательное снабжение", statsEn: ["Magic Monster Packs have 35% chance to have an additional Modifier"], statsRu: ["Группы волшебных монстров с 35% шансом могут обладать дополнительным свойством"] },
  { master: "Doryani", masterRu: "Дориани", row: 3, nameEn: "Volatile Connection", nameRu: "Неустойчивое соединение", statsEn: ["15% chance areas are Cleansed or Corrupted"], statsRu: ["Области с 15% шансом будут очищены или осквернены"] },
  { master: "Doryani", masterRu: "Дориани", row: 3, nameEn: "Mechanical Guardians", nameRu: "Механические стражи", statsEn: ["Non-Unique Strongboxes are guarded by a dormant Construct", "These Strongboxes only roll Modifiers which apply to the Construct", "Opening the Strongbox activates the Construct", "Strongboxes have 2% increased Item Quantity per Modifier"], statsRu: ["Неуникальные ларцы охраняются спящим конструктом", "На ларцах появляются только свойства, влияющие на конструкта", "Открытие ларца пробуждает конструкта", "2% увеличение количества предметов в ларцах за каждое свойство на них"] },
  { master: "Doryani", masterRu: "Дориани", row: 3, nameEn: "Hidden Patterns", nameRu: "Скрытые закономерности", statsEn: ["10% chance when completing a Map to make nearby Maps accessible"], statsRu: ["10% шанс при завершении карты сделать ближайшие карты доступными"] },
  { master: "Doryani", masterRu: "Дориани", row: 4, nameEn: "Dam the River", nameRu: "Запруживание реки", statsEn: ["Azmeri Spirits may Influence Rare monsters", "Azmeri Spirits only Possess monsters after reaching maximum empowerment"], statsRu: ["Духи азмири могут влиять на редких монстров", "Духи азмири вселяются в монстров только после достижения максимального усиления"] },
  { master: "Doryani", masterRu: "Дориани", row: 4, nameEn: "Remnants of Greatness", nameRu: "Остатки величия", statsEn: ["Map Bosses have 20% chance to be guarding a Precursor Terraformer which can be used to change the biome of a group of maps nearby"], statsRu: ["Боссы карты с 20% шансом будут охранять терраформеры Предтеч, с помощью которого можно изменить биом группы ближайших карт"] },
  { master: "Doryani", masterRu: "Дориани", row: 4, nameEn: "Head of the Snake", nameRu: "Голова змеи", statsEn: ["Pinnacle Bosses have 25% chance to drop an additional Unique item", "Players may not Revive during Pinnacle Boss Encounters", "Powerful Map Bosses have 5% chance when defeated to reveal a nearby Citadel"], statsRu: ["Из верховных боссов с 25% шансом может выпасть дополнительный уникальный предмет", "В бою с верховными боссами вы не можете возрождаться", "Могучие боссы карты с 5% шансом могут раскрыть расположение ближайшей цитадели при своем поражении"] },

  { master: "Jado", masterRu: "Джадо", row: 1, nameEn: "Trove Seekers", nameRu: "Искатели кладов", statsEn: ["100% increased amount of Rare Chests", "Strongboxes have 100% increased chance to be Unique"], statsRu: ["100% увеличение количества редких сундуков", "Ларцы с увеличенным на 100% шансом могут оказаться уникальными"] },
  { master: "Jado", masterRu: "Джадо", row: 1, nameEn: "In The Wrong Hands", nameRu: "Не в тех руках", statsEn: ["Powerful Map Bosses drop an additional unique item"], statsRu: ["Из могучих боссов карт выпадает дополнительный уникальный предмет"] },
  { master: "Jado", masterRu: "Джадо", row: 1, nameEn: "Unexpected Missions", nameRu: "Неожиданные задания", statsEn: ["Corrupted Waystones open Maps with 1 additional random Modifiers", "Corrupted Waystones open a Random Map Area when used on Basic Maps"], statsRu: ["Оскверненные путевые камни открывают карты с 1 дополнительным случайным свойством", "Оскверненные путевые камни открывают случайную область карт при использовании на обычных картах"] },
  { master: "Jado", masterRu: "Джадо", row: 2, nameEn: "Unforeseen Threats", nameRu: "Непредвиденные угрозы", statsEn: ["5% chance on completing Maps for a nearby Anomaly Map to be revealed"], statsRu: ["5% шанс при завершении карты раскрыть ближайшую аномальную карту"] },
  { master: "Jado", masterRu: "Джадо", row: 2, nameEn: "Mysterious Gifts", nameRu: "Загадочные дары", statsEn: ["Rare Strongbox Monsters have 5% chance to drop a Cryptic Key", "Unique Monsters have 1% chance to drop a Cryptic Key"], statsRu: ["Из редких монстров ларцов с 5% шансом может выпасть Скрытый ключ", "Из уникальных монстров с 1% шансом может выпасть Скрытый ключ"] },
  { master: "Jado", masterRu: "Джадо", row: 2, nameEn: "Secrets of the Azmeri", nameRu: "Секреты Азмири", statsEn: ["Players that kill Possessed monsters are Possessed by one Non-Released Spirit for 2 seconds per 10 empowerment of the Azmeri Spirit", "Players may only be Possessed by one Azmeri Spirit this way", "50% reduced maximum empowerment of Azmeri Spirits"], statsRu: ["Игроки, убившие одержимых монстров, становятся одержимыми одним из не выпущенных духов на 2 сек. за каждые 10 усиления духом азмири", "Таким путем игроки могут быть одержимы только одним духом азмири", "50% уменьшение максимального усиления духов азмири"] },
  { master: "Jado", masterRu: "Джадо", row: 3, nameEn: "Partial Translations", nameRu: "Частичный перевод", statsEn: ["Randomly gain between 0 and 40% increased effect of Explicit Modifiers on Tablets"], statsRu: ["Дарует случайное усиление добавленных свойств на плитках в размере от 0 до 40%"] },
  { master: "Jado", masterRu: "Джадо", row: 3, nameEn: "Stolen Relics", nameRu: "Украденные реликвии", statsEn: ["Unique Strongboxes may be the Legacy of the Order, dropping a Twilight Reliquary Key"], statsRu: ["Уникальные ларцы могут оказаться Наследием Ордена с ключом от Сумеречного Реликвария"] },
  { master: "Jado", masterRu: "Джадо", row: 3, nameEn: "Long Days", nameRu: "Долгие дни", statsEn: ["20% more chance of Random Extra Content"], statsRu: ["На 20% больше шанса появления случайного дополнительного контента"] },
  { master: "Jado", masterRu: "Джадо", row: 4, nameEn: "Keen Appraisal", nameRu: "Внимательная оценка", statsEn: ["50% increased Exceptional Items found"], statsRu: ["50% увеличение количества находимых исключительных предметов"] },
  { master: "Jado", masterRu: "Джадо", row: 4, nameEn: "Untold Histories", nameRu: "Нерасказанные истории", statsEn: ["35% increased chance to find Lineage Supports", "Pinnacle Bosses take 35% less Damage", "Pinnacle Bosses have a 50% increased chance to drop Lineage Supports"], statsRu: ["35% увеличение шанса нахождения династических камней поддержки", "Верховные боссы получают на 35% меньше урона", "Из верховных боссов с увеличенным на 50% шансом может выпасть династический камень поддержки"] },
  { master: "Jado", masterRu: "Джадо", row: 4, nameEn: "Ancient Activations", nameRu: "Древняя активность", statsEn: ["Powerful Map Bosses have 5% chance to add an Ancient Modifier to a nearby Map"], statsRu: ["Могучие боссы карты с 5% шансом могут добавить древнее свойство на ближайшую карту"] }
];

const MASTER_PRESETS = {
  hilda_ritual: {
    master: "Hilda",
    nodes: ["Breeding Season", "Ancient Inscriptions", "Mighty Prey", "Patient Battue"]
  },
  doryani_maps: {
    master: "Doryani",
    nodes: ["Evolutionary Pressure", "Remnants of Greatness", "Hidden Patterns", "Head of the Snake"]
  },
  jado_lineage: {
    master: "Jado",
    nodes: ["Partial Translations", "Long Days", "Keen Appraisal", "Untold Histories"]
  }
};

/* ---------- Safe DOM & Storage Helpers ---------- */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) node.setAttribute(k, String(v));
  }
  return node;
}

function safeReadStorage(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function safeWriteStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota/privacy storage errors
  }
}

function showToast(message) {
  const toast = document.getElementById("copy-toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(showToast._timer);
  showToast._timer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 1900);
}

/* ---------- Application State ---------- */
const state = {
  atlasData: null,
  guidesData: { multiChoiceGuides: {}, builds: [] },
  treesById: new Map(),
  nodesByTreeId: new Map(),
  activeTab: "global", // tree.id or "masters"
  selectedNodeId: null,
  showEnStats: true,
  searchQuery: "",
  allocatedByTree: {}, // { [treeId]: Set<nodeId> }
  choicesByNode: {}, // { [nodeId]: 1..N }
  activeBuildId: null,
  buildStepCount: 0,
  // Viewport state in SVG coordinate units
  viewBox: { x: 0, y: 0, w: 2000, h: 1600 },
  baseViewBox: { x: 0, y: 0, w: 2000, h: 1600 },
  // Masters state
  activeMaster: "Hilda",
  mastersLang: "ru",
  mastersSelected: { Hilda: [], Doryani: [], Jado: [] }
};

function getCurrentTree() {
  return state.treesById.get(state.activeTab) || null;
}

function getCurrentNodesMap() {
  return state.nodesByTreeId.get(state.activeTab) || new Map();
}

function getAllocatedSet(treeId) {
  if (!state.allocatedByTree[treeId]) {
    const tree = state.treesById.get(treeId);
    state.allocatedByTree[treeId] = new Set(tree?.startId ? [tree.startId] : []);
  }
  return state.allocatedByTree[treeId];
}

function getActiveBuild() {
  if (!state.activeBuildId) return null;
  const tree = getCurrentTree();
  if (!tree) return null;
  return (
    state.guidesData.builds.find(
      (b) => b.id === state.activeBuildId && b.tree === tree.id
    ) || null
  );
}

function persistAtlasState() {
  const allocatedObj = {};
  for (const [treeId, set] of Object.entries(state.allocatedByTree)) {
    allocatedObj[treeId] = [...set];
  }
  safeWriteStorage(ATLAS_STORAGE_KEY, {
    allocatedByTree: allocatedObj,
    choicesByNode: { ...state.choicesByNode }
  });
}

function loadMastersState() {
  const saved = safeReadStorage(MASTERS_STORAGE_KEY);
  if (!saved || typeof saved !== "object") return;
  for (const m of ["Hilda", "Doryani", "Jado"]) {
    if (Array.isArray(saved[m])) {
      const validNames = new Set(
        MASTERS_DATA.filter((item) => item.master === m).map((item) => item.nameEn)
      );
      state.mastersSelected[m] = saved[m]
        .filter((name) => typeof name === "string" && validNames.has(name))
        .slice(0, 4);
    }
  }
}

function persistMastersState() {
  safeWriteStorage(MASTERS_STORAGE_KEY, state.mastersSelected);
}

/* ---------- Viewport / Pan / Zoom ---------- */
function applyViewBox() {
  const svg = document.getElementById("atlas-svg");
  if (!svg) return;
  const { x, y, w, h } = state.viewBox;
  svg.setAttribute("viewBox", `${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);

  const pctEl = document.getElementById("zoom-pct-label");
  if (pctEl && state.baseViewBox.w > 0) {
    const pct = Math.round((state.baseViewBox.w / w) * 100);
    pctEl.textContent = `${pct}%`;
  }
}

function fitTreeToView(tree) {
  if (!tree?.bounds) return;
  const pad = 170;
  const minX = tree.bounds.minX - pad;
  const minY = tree.bounds.minY - pad;
  const w = Math.max(400, tree.bounds.maxX - tree.bounds.minX + pad * 2);
  const h = Math.max(400, tree.bounds.maxY - tree.bounds.minY + pad * 2);

  state.baseViewBox = { x: minX, y: minY, w, h };
  state.viewBox = { x: minX, y: minY, w, h };
  applyViewBox();
}

function zoomAtClientPoint(factor, clientX, clientY) {
  const svg = document.getElementById("atlas-svg");
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const minW = state.baseViewBox.w / 6;
  const maxW = state.baseViewBox.w * 1.75;
  const nextW = Math.max(minW, Math.min(maxW, state.viewBox.w * factor));
  const actualFactor = nextW / state.viewBox.w;
  const nextH = state.viewBox.h * actualFactor;

  const relX = clientX != null ? (clientX - rect.left) / rect.width : 0.5;
  const relY = clientY != null ? (clientY - rect.top) / rect.height : 0.5;

  state.viewBox.x += (state.viewBox.w - nextW) * relX;
  state.viewBox.y += (state.viewBox.h - nextH) * relY;
  state.viewBox.w = nextW;
  state.viewBox.h = nextH;
  applyViewBox();
}

function centerOnNode(nodeId) {
  const nodesMap = getCurrentNodesMap();
  const node = nodesMap.get(nodeId);
  if (!node) return;

  // Ensure reasonable zoom when centering from a zoomed-out global tree
  const targetMaxW = Math.min(state.baseViewBox.w, 1650);
  if (state.viewBox.w > targetMaxW) {
    const ratio = targetMaxW / state.viewBox.w;
    state.viewBox.w = targetMaxW;
    state.viewBox.h *= ratio;
  }

  state.viewBox.x = node.x - state.viewBox.w / 2;
  state.viewBox.y = node.y - state.viewBox.h / 2;
  applyViewBox();
}

function setupCanvasInteractions() {
  const wrap = document.getElementById("atlas-canvas-wrap");
  const svg = document.getElementById("atlas-svg");
  if (!wrap || !svg) return;

  let dragging = false;
  let moved = false;
  let startClientX = 0;
  let startClientY = 0;
  let startViewX = 0;
  let startViewY = 0;
  let pinchStartDist = 0;

  wrap.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.16 : 0.86;
      zoomAtClientPoint(factor, e.clientX, e.clientY);
    },
    { passive: false }
  );

  wrap.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    dragging = true;
    moved = false;
    startClientX = e.clientX;
    startClientY = e.clientY;
    startViewX = state.viewBox.x;
    startViewY = state.viewBox.y;
    wrap.classList.add("is-dragging");
  });

  window.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - startClientX;
    const dy = e.clientY - startClientY;
    if (Math.hypot(dx, dy) > 5) moved = true;
    if (!moved) return;

    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    // Preserve aspect ratio scale of SVG viewBox
    const scale = Math.max(state.viewBox.w / rect.width, state.viewBox.h / rect.height);
    state.viewBox.x = startViewX - dx * scale;
    state.viewBox.y = startViewY - dy * scale;
    applyViewBox();
  });

  window.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    wrap.classList.remove("is-dragging");
    if (moved) {
      wrap.dataset.justDragged = "1";
      window.setTimeout(() => {
        delete wrap.dataset.justDragged;
      }, 60);
    }
  });

  // Two-finger pinch zoom for touch devices
  wrap.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 2) {
        dragging = false;
        pinchStartDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    },
    { passive: true }
  );

  wrap.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length === 2 && pinchStartDist > 0) {
        e.preventDefault();
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (dist > 10) {
          const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
          const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
          zoomAtClientPoint(pinchStartDist / dist, midX, midY);
          pinchStartDist = dist;
        }
      }
    },
    { passive: false }
  );
}

/* ---------- Render: 8 Tabs ---------- */
function renderTabs() {
  const tabsEl = document.getElementById("atlas-tabs");
  if (!tabsEl || !state.atlasData) return;

  const fragment = document.createDocumentFragment();

  for (const treeId of TREE_ORDER) {
    const tree = state.treesById.get(treeId);
    if (!tree) continue;

    const allocated = getAllocatedSet(tree.id);
    const spentPoints = Math.max(0, allocated.size - (allocated.has(tree.startId) ? 1 : 0));
    const maxPoints = Math.max(0, tree.nodes.length - 1);

    const btn = el("button", "atlas-tab-btn");
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(state.activeTab === tree.id));
    if (state.activeTab === tree.id) btn.classList.add("is-active");

    btn.appendChild(el("span", null, tree.nameRu || tree.name));
    btn.appendChild(el("span", "atlas-tab-count num", `${spentPoints}/${maxPoints}`));

    btn.addEventListener("click", () => {
      switchTab(tree.id);
    });
    fragment.appendChild(btn);
  }

  // 8th tab: Masters 3x12
  const totalMastersSelected =
    state.mastersSelected.Hilda.length +
    state.mastersSelected.Doryani.length +
    state.mastersSelected.Jado.length;

  const mastersBtn = el("button", "atlas-tab-btn is-masters");
  mastersBtn.type = "button";
  mastersBtn.setAttribute("role", "tab");
  mastersBtn.setAttribute("aria-selected", String(state.activeTab === "masters"));
  if (state.activeTab === "masters") mastersBtn.classList.add("is-active");

  mastersBtn.appendChild(el("span", null, "Мастера (Hilda / Doryani / Jado)"));
  mastersBtn.appendChild(el("span", "atlas-tab-count num", `${totalMastersSelected}/12`));
  mastersBtn.addEventListener("click", () => {
    switchTab("masters");
  });
  fragment.appendChild(mastersBtn);

  tabsEl.replaceChildren(fragment);
}

function switchTab(tabId) {
  state.activeTab = tabId;
  state.activeBuildId = null;
  state.buildStepCount = 0;

  const treeSection = document.getElementById("atlas-tree-section");
  const mastersSection = document.getElementById("atlas-masters-section");

  if (tabId === "masters") {
    treeSection?.classList.add("is-hidden");
    mastersSection?.classList.remove("is-hidden");
    renderTabs();
    renderMastersPanel();
    return;
  }

  mastersSection?.classList.add("is-hidden");
  treeSection?.classList.remove("is-hidden");

  const tree = getCurrentTree();
  if (tree) {
    // Select first multi-choice node or start node by default
    const defaultNode =
      tree.nodes.find((n) => n.id === "35469") ||
      tree.nodes.find((n) => n.isMultiChoice) ||
      tree.nodes.find((n) => n.id === tree.startId) ||
      tree.nodes[0];
    state.selectedNodeId = defaultNode ? defaultNode.id : null;
    fitTreeToView(tree);
  }

  renderAllTreeUI();
}

/* ---------- Render: Builds & Step-by-Step Bar ---------- */
function renderBuildsBar() {
  const tree = getCurrentTree();
  const listEl = document.getElementById("atlas-builds-list");
  const stepperEl = document.getElementById("atlas-stepper-controls");
  const metaEl = document.getElementById("atlas-build-meta");
  const counterEl = document.getElementById("step-counter");
  const prevBtn = document.getElementById("step-prev-btn");
  const nextBtn = document.getElementById("step-next-btn");
  if (!tree || !listEl) return;

  const treeBuilds = (state.guidesData.builds || []).filter((b) => b.tree === tree.id);
  const frag = document.createDocumentFragment();

  if (treeBuilds.length === 0) {
    frag.appendChild(
      el("span", "atlas-build-empty", "Для этого дерева можно собирать свой маршрут кликом по узлам.")
    );
  } else {
    for (const build of treeBuilds) {
      const btn = el("button", "atlas-btn atlas-btn-sm");
      btn.type = "button";
      if (state.activeBuildId === build.id) btn.classList.add("is-active");
      const pts = Number.isFinite(Number(build.points))
        ? build.points
        : Array.isArray(build.order)
          ? build.order.length
          : 0;
      btn.textContent = `${build.title} (${pts} очк.)`;
      btn.addEventListener("click", () => {
        if (state.activeBuildId === build.id) {
          state.activeBuildId = null;
          state.buildStepCount = 0;
        } else {
          state.activeBuildId = build.id;
          const totalSteps = Array.isArray(build.order) ? build.order.length : 0;
          state.buildStepCount = totalSteps > 0 ? 1 : 0;
          const progress = getBuildProgressState(tree, build, state.buildStepCount);
          if (progress.currentStepNodeId) {
            state.selectedNodeId = progress.currentStepNodeId;
            centerOnNode(progress.currentStepNodeId);
          }
        }
        renderAllTreeUI();
      });
      frag.appendChild(btn);
    }
  }
  listEl.replaceChildren(frag);

  const activeBuild = getActiveBuild();
  if (!activeBuild) {
    stepperEl?.classList.add("is-hidden");
    metaEl?.classList.add("is-hidden");
    return;
  }

  const totalSteps = Array.isArray(activeBuild.order) ? activeBuild.order.length : 0;
  const progress = getBuildProgressState(tree, activeBuild, state.buildStepCount);

  stepperEl?.classList.remove("is-hidden");
  if (counterEl) {
    counterEl.textContent = `Шаг ${state.buildStepCount} / ${totalSteps}`;
  }
  if (prevBtn) prevBtn.disabled = state.buildStepCount <= 1;
  if (nextBtn) nextBtn.disabled = state.buildStepCount >= totalSteps;

  if (metaEl) {
    metaEl.classList.remove("is-hidden");
    const metaFrag = document.createDocumentFragment();
    metaFrag.appendChild(el("strong", null, activeBuild.title));
    if (activeBuild.goal) {
      metaFrag.appendChild(el("span", "atlas-build-meta-goal", activeBuild.goal));
    }
    const curNodeId = progress.currentStepNodeId;
    const stepNote = curNodeId && activeBuild.stepNotes ? activeBuild.stepNotes[curNodeId] : null;
    if (curNodeId) {
      const curNode = getCurrentNodesMap().get(curNodeId);
      const nodeTitle = curNode ? `${curNode.name} (${curNode.nameRu || curNode.name})` : curNodeId;
      const noteText = stepNote
        ? `Шаг ${state.buildStepCount} — ${nodeTitle}: ${stepNote}`
        : `Шаг ${state.buildStepCount}: ${nodeTitle}`;
      metaFrag.appendChild(el("div", "atlas-build-meta-stepnote", noteText));
    }
    metaEl.replaceChildren(metaFrag);
  }
}

/* ---------- Sprite Frame Resolver ---------- */
function resolveFrameKey(node, isAllocated, canAllocate) {
  if (node.kind === "start") return "WormholeFrameAllocated";
  if (node.kind === "keystone") {
    if (isAllocated) return "KeystoneFrameAllocated";
    if (canAllocate) return "KeystoneFrameCanAllocate";
    return "KeystoneFrameUnallocated";
  }
  if (node.kind === "notable") {
    if (isAllocated) return "NotableFrameAllocated";
    if (canAllocate) return "NotableFrameCanAllocate";
    return "NotableFrameUnallocated";
  }
  if (isAllocated) return "PSSkillFrameActive";
  if (canAllocate) return "PSSkillFrameHighlighted";
  return "PSSkillFrame";
}

function createNodeIconSvg(node, sizePx) {
  const sprites = state.atlasData?.sprites;
  const s = node?.sprite;
  if (!sprites || !s) return el("span", null, "•");

  const svg = svgEl("svg", {
    class: "insp-icon-svg",
    width: sizePx,
    height: sizePx,
    viewBox: `${s.x} ${s.y} ${s.w} ${s.h}`,
    "aria-hidden": "true"
  });
  svg.appendChild(
    svgEl("image", {
      href: sprites.skillsSheet,
      width: sprites.skillsSize.w,
      height: sprites.skillsSize.h
    })
  );
  return svg;
}

/* ---------- Render: SVG Canvas ---------- */
function renderSvgTree() {
  const tree = getCurrentTree();
  const svg = document.getElementById("atlas-svg");
  if (!tree || !svg || !state.atlasData) return;

  const nodesById = getCurrentNodesMap();
  const allocated = getAllocatedSet(tree.id);
  const activeBuild = getActiveBuild();
  const buildProgress = activeBuild
    ? getBuildProgressState(tree, activeBuild, state.buildStepCount)
    : null;
  const matchedSet = searchTreeNodes(tree, state.searchQuery);
  const hasSearch = state.searchQuery.trim().length > 0;

  // Update toolbar title & points
  const titleEl = document.getElementById("canvas-tree-title");
  if (titleEl) titleEl.textContent = `${tree.nameRu} · ${tree.name}`;

  const spentPoints = Math.max(0, allocated.size - (allocated.has(tree.startId) ? 1 : 0));
  const maxPoints = Math.max(0, tree.nodes.length - 1);
  const pointsEl = document.getElementById("canvas-points-pill");
  if (pointsEl) pointsEl.textContent = `${spentPoints} / ${maxPoints} очк.`;

  // Search counter
  const searchCountEl = document.getElementById("atlas-search-count");
  const searchClearBtn = document.getElementById("atlas-search-clear");
  if (searchClearBtn) searchClearBtn.classList.toggle("is-hidden", !hasSearch);
  if (searchCountEl) {
    searchCountEl.classList.toggle("is-hidden", !hasSearch);
    if (hasSearch) searchCountEl.textContent = `Найдено: ${matchedSet.size}`;
  }

  // Compute canAllocate set (neighbors of any allocated node)
  const canAllocateSet = new Set();
  for (const allocId of allocated) {
    const n = nodesById.get(allocId);
    if (!n || !Array.isArray(n.neighbors)) continue;
    for (const nb of n.neighbors) {
      if (!allocated.has(nb)) canAllocateSet.add(nb);
    }
  }

  const sprites = state.atlasData.sprites;
  const frag = document.createDocumentFragment();

  // Layer 1: Edges (arc & line)
  const edgesLayer = svgEl("g", { class: "atlas-edges-layer" });
  for (const edge of tree.edges) {
    const d = buildEdgeSvgPath(edge, nodesById);
    if (!d) continue;

    const isAllocEdge = allocated.has(edge.from) && allocated.has(edge.to);
    const isBuildEdge =
      !isAllocEdge &&
      buildProgress &&
      buildProgress.allocated.has(edge.from) &&
      buildProgress.allocated.has(edge.to);

    let cls = "atlas-edge";
    if (isAllocEdge) cls += " is-allocated";
    else if (isBuildEdge) cls += " is-build";

    edgesLayer.appendChild(svgEl("path", { class: cls, d }));
  }
  frag.appendChild(edgesLayer);

  // Layer 2: Nodes
  const nodesLayer = svgEl("g", { class: "atlas-nodes-layer" });
  for (const node of tree.nodes) {
    const vis = NODE_VISUAL[node.kind] || NODE_VISUAL.small;
    const isAllocated = allocated.has(node.id);
    const canAllocate = canAllocateSet.has(node.id);
    const isSelected = state.selectedNodeId === node.id;
    const isInBuild = Boolean(buildProgress && buildProgress.allocated.has(node.id));
    const stepNum = buildProgress ? buildProgress.stepNumbers.get(node.id) : null;
    const isCurrentStep = Boolean(buildProgress && buildProgress.currentStepNodeId === node.id);
    const isSearchMatch = hasSearch && matchedSet.has(node.id);
    const isDimmed = hasSearch && !isSearchMatch;

    let cls = "atlas-node";
    if (isAllocated) cls += " is-allocated";
    else if (canAllocate) cls += " is-can-allocate";
    if (isInBuild) cls += " is-build";
    if (isSelected) cls += " is-selected";
    if (isDimmed) cls += " atlas-node-dimmed";

    const g = svgEl("g", {
      class: cls,
      "data-node-id": node.id,
      tabindex: "0",
      role: "button",
      "aria-label": `${node.name} (${node.nameRu || node.name})`
    });

    // Dark obsidian backing circle
    g.appendChild(
      svgEl("circle", {
        class: "atlas-node-bg",
        cx: node.x,
        cy: node.y,
        r: vis.iconR + 3
      })
    );

    // Nested SVG sprite tile clipped cleanly to circle (userSpaceOnUse)
    if (node.sprite && sprites?.skillsSheet) {
      const s = node.sprite;
      const tileClipId = `atlas-tile-clip-${node.id}`;
      const iconSvg = svgEl("svg", {
        class: "atlas-node-icon",
        overflow: "hidden",
        x: node.x - vis.iconR,
        y: node.y - vis.iconR,
        width: vis.iconR * 2,
        height: vis.iconR * 2,
        viewBox: `${s.x} ${s.y} ${s.w} ${s.h}`
      });
      const iconDefs = svgEl("defs");
      const iconClip = svgEl("clipPath", {
        id: tileClipId,
        clipPathUnits: "userSpaceOnUse"
      });
      iconClip.appendChild(
        svgEl("circle", {
          cx: s.x + s.w / 2,
          cy: s.y + s.h / 2,
          r: Math.min(s.w, s.h) * 0.48
        })
      );
      iconDefs.appendChild(iconClip);
      iconSvg.appendChild(iconDefs);
      iconSvg.appendChild(
        svgEl("image", {
          href: sprites.skillsSheet,
          width: sprites.skillsSize.w,
          height: sprites.skillsSize.h,
          "clip-path": `url(#${tileClipId})`
        })
      );
      g.appendChild(iconSvg);
    }

    // Sprite frame overlay (clipped with userSpaceOnUse rect)
    const frameKey = resolveFrameKey(node, isAllocated, canAllocate);
    const frameRect = sprites?.frames?.[frameKey];
    if (frameRect && sprites?.frameSheet) {
      const fs = vis.frameSize;
      const frameClipId = `atlas-frame-clip-${node.id}`;
      const frameSvg = svgEl("svg", {
        class: "atlas-node-frame",
        overflow: "hidden",
        x: node.x - fs / 2,
        y: node.y - fs / 2,
        width: fs,
        height: fs,
        viewBox: `${frameRect.x} ${frameRect.y} ${frameRect.w} ${frameRect.h}`,
        style: "pointer-events:none;"
      });
      const frameDefs = svgEl("defs");
      const frameClip = svgEl("clipPath", {
        id: frameClipId,
        clipPathUnits: "userSpaceOnUse"
      });
      frameClip.appendChild(
        svgEl("rect", {
          x: frameRect.x,
          y: frameRect.y,
          width: frameRect.w,
          height: frameRect.h
        })
      );
      frameDefs.appendChild(frameClip);
      frameSvg.appendChild(frameDefs);
      frameSvg.appendChild(
        svgEl("image", {
          href: sprites.frameSheet,
          width: sprites.frameSize.w,
          height: sprites.frameSize.h,
          "clip-path": `url(#${frameClipId})`
        })
      );
      g.appendChild(frameSvg);
    }

    // Double golden ring for multi-choice nodes
    if (node.isMultiChoice) {
      g.appendChild(
        svgEl("circle", {
          class: "atlas-node-multi-outer",
          cx: node.x,
          cy: node.y,
          r: vis.frameSize / 2 + 8
        })
      );
      g.appendChild(
        svgEl("circle", {
          class: "atlas-node-multi-inner",
          cx: node.x,
          cy: node.y,
          r: vis.frameSize / 2 + 2
        })
      );
    }

    // Search match highlight ring
    if (isSearchMatch) {
      g.appendChild(
        svgEl("circle", {
          class: "atlas-node-search-ring",
          cx: node.x,
          cy: node.y,
          r: vis.frameSize / 2 + 15
        })
      );
    }

    // Selected node focus ring
    if (isSelected) {
      g.appendChild(
        svgEl("circle", {
          class: "atlas-node-selected-ring",
          cx: node.x,
          cy: node.y,
          r: vis.frameSize / 2 + 12
        })
      );
    }

    // Multi-choice mini badge [1]/[2]/[3]/? on bottom-right
    if (node.isMultiChoice) {
      const userChoice = state.choicesByNode[node.id];
      const buildChoice = buildProgress?.choices?.[node.id];
      const displayedChoice = userChoice || buildChoice || null;
      const bx = node.x + vis.badgeOffset;
      const by = node.y + vis.badgeOffset;

      const bgCls = displayedChoice
        ? "atlas-choice-pill-bg is-set"
        : "atlas-choice-pill-bg";
      g.appendChild(
        svgEl("rect", {
          class: bgCls,
          x: bx - 22,
          y: by - 16,
          width: 44,
          height: 32,
          rx: 9
        })
      );
      const txt = svgEl("text", {
        class: "atlas-choice-pill-text",
        x: bx,
        y: by
      });
      txt.textContent = displayedChoice ? `[${displayedChoice}]` : "?";
      g.appendChild(txt);
    }

    // Step-by-step build order number 1, 2, 3... on top-left
    if (stepNum != null) {
      const sx = node.x - vis.badgeOffset;
      const sy = node.y - vis.badgeOffset;
      g.appendChild(
        svgEl("circle", {
          class: isCurrentStep ? "atlas-step-pill-bg is-current" : "atlas-step-pill-bg",
          cx: sx,
          cy: sy,
          r: 21
        })
      );
      const st = svgEl("text", {
        class: "atlas-step-pill-text",
        x: sx,
        y: sy
      });
      st.textContent = String(stepNum);
      g.appendChild(st);
    }

    // Invisible hit area for comfortable clicking
    g.appendChild(
      svgEl("circle", {
        class: "atlas-node-hit",
        cx: node.x,
        cy: node.y,
        r: Math.max(vis.frameSize / 2 + 8, 36)
      })
    );

    const titleElSvg = svgEl("title");
    titleElSvg.textContent = `${node.name} — ${node.nameRu || node.name}`;
    g.appendChild(titleElSvg);

    g.addEventListener("click", (e) => {
      e.stopPropagation();
      const wrap = document.getElementById("atlas-canvas-wrap");
      if (wrap?.dataset.justDragged) return;
      state.selectedNodeId = node.id;
      renderSvgTree();
      renderInspector();
    });

    g.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      toggleNodeAllocation(node.id);
    });

    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        state.selectedNodeId = node.id;
        renderSvgTree();
        renderInspector();
      }
    });

    nodesLayer.appendChild(g);
  }
  frag.appendChild(nodesLayer);

  svg.replaceChildren(frag);
  applyViewBox();
}

/* ---------- Allocation Actions ---------- */
function toggleNodeAllocation(nodeId) {
  const tree = getCurrentTree();
  if (!tree || !nodeId) return;
  const allocated = getAllocatedSet(tree.id);

  if (nodeId === tree.startId) return;

  if (allocated.has(nodeId)) {
    const nextSet = removeNodeKeepingConnected(tree, allocated, nodeId);
    const removedCount = allocated.size - nextSet.size;
    state.allocatedByTree[tree.id] = nextSet;
    persistAtlasState();
    if (removedCount > 1) {
      showToast(`Снято ${removedCount} узлов (включая зависимую ветку)`);
    }
  } else {
    const path = findShortestPath(tree, allocated, nodeId);
    if (path.length === 0) return;
    for (const id of path) {
      allocated.add(id);
    }
    // Auto-select defaultChoice for newly allocated multi-choice nodes if not yet chosen
    const nodesMap = getCurrentNodesMap();
    for (const id of path) {
      const n = nodesMap.get(id);
      if (n?.isMultiChoice && !state.choicesByNode[id]) {
        const guide = state.guidesData.multiChoiceGuides?.[id];
        if (
          guide &&
          Number.isInteger(guide.defaultChoice) &&
          guide.defaultChoice >= 1 &&
          guide.defaultChoice <= n.options.length
        ) {
          state.choicesByNode[id] = guide.defaultChoice;
        }
      }
    }
    persistAtlasState();
  }

  state.selectedNodeId = nodeId;
  renderAllTreeUI();
}

/* ---------- Render: Right Inspector ---------- */
function renderInspector() {
  const panel = document.getElementById("atlas-inspector");
  const tree = getCurrentTree();
  if (!panel || !tree) return;

  const nodesMap = getCurrentNodesMap();
  const node = state.selectedNodeId ? nodesMap.get(state.selectedNodeId) : null;
  if (!node) {
    panel.replaceChildren(
      el(
        "div",
        "atlas-inspector-empty",
        "Выберите любой узел на дереве, чтобы увидеть его статы и варианты выбора."
      )
    );
    return;
  }

  const allocated = getAllocatedSet(tree.id);
  const isAllocated = allocated.has(node.id);
  const isStart = node.id === tree.startId;
  const activeBuild = getActiveBuild();
  const buildProgress = activeBuild
    ? getBuildProgressState(tree, activeBuild, state.buildStepCount)
    : null;
  const stepNum = buildProgress ? buildProgress.stepNumbers.get(node.id) : null;
  const stepNote = activeBuild?.stepNotes?.[node.id] || null;
  const guide = state.guidesData.multiChoiceGuides?.[node.id] || null;

  const frag = document.createDocumentFragment();

  // Header: Icon + EN Title + RU Subtitle + Badges
  const head = el("div", "insp-head");
  const iconSlot = el("div", node.isMultiChoice ? "insp-icon-slot is-multi" : "insp-icon-slot");
  iconSlot.appendChild(createNodeIconSvg(node, 50));
  head.appendChild(iconSlot);

  const titleCol = el("div", "insp-title-col");
  const badges = el("div", "insp-badges");
  badges.appendChild(
    el(
      "span",
      node.kind === "keystone" ? "insp-badge is-keystone" : "insp-badge",
      KIND_LABELS_RU[node.kind] || node.kind
    )
  );
  if (isAllocated) {
    badges.appendChild(el("span", "insp-badge is-allocated", isStart ? "Старт" : "Взято"));
  }
  if (node.isMultiChoice) {
    badges.appendChild(el("span", "insp-badge is-keystone", `Мульти-нода (${node.options.length})`));
  }
  if (stepNum != null) {
    badges.appendChild(el("span", "insp-badge is-step num", `Шаг #${stepNum}`));
  }
  titleCol.appendChild(badges);

  titleCol.appendChild(el("h2", "insp-name-en", node.name));
  if (node.nameRu && node.nameRu !== node.name) {
    titleCol.appendChild(el("div", "atlas-ru-sub", node.nameRu));
  }
  head.appendChild(titleCol);
  frag.appendChild(head);

  // Action buttons: Allocate / Remove + Copy EN/RU
  const actions = el("div", "insp-actions");
  if (isStart) {
    const startBtn = el("button", "atlas-btn", "Стартовый узел дерева");
    startBtn.type = "button";
    startBtn.disabled = true;
    actions.appendChild(startBtn);
  } else if (isAllocated) {
    const afterRemove = removeNodeKeepingConnected(tree, allocated, node.id);
    const dropCount = allocated.size - afterRemove.size;
    const removeLabel =
      dropCount > 1 ? `Снять (−${dropCount} очк. с веткой)` : "Снять (−1 очк.)";
    const removeBtn = el("button", "atlas-btn atlas-btn-danger", removeLabel);
    removeBtn.type = "button";
    removeBtn.addEventListener("click", () => toggleNodeAllocation(node.id));
    actions.appendChild(removeBtn);
  } else {
    const path = findShortestPath(tree, allocated, node.id);
    const allocLabel =
      path.length > 1
        ? `Взять (с путём +${path.length} очк.)`
        : path.length === 1
          ? "Взять (+1 очк.)"
          : "Недостижимо";
    const allocBtn = el("button", "atlas-btn atlas-btn-emerald", allocLabel);
    allocBtn.type = "button";
    allocBtn.disabled = path.length === 0;
    allocBtn.addEventListener("click", () => toggleNodeAllocation(node.id));
    actions.appendChild(allocBtn);
  }

  const copyBtn = el("button", "atlas-btn atlas-btn-sm atlas-btn-copy", "Копировать EN");
  copyBtn.type = "button";
  copyBtn.addEventListener("click", () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(node.name).then(() => showToast(`Скопировано: ${node.name}`));
    }
  });
  actions.appendChild(copyBtn);
  frag.appendChild(actions);

  // Build step note (if active build has note for this node)
  if (stepNote) {
    const noteBox = el("div", "insp-step-note");
    noteBox.appendChild(
      el(
        "div",
        "insp-step-note-title",
        stepNum != null ? `Почему берём на шаге #${stepNum}` : "Заметка сборки"
      )
    );
    noteBox.appendChild(el("div", null, stepNote));
    frag.appendChild(noteBox);
  }

  // Base Stats (RU + toggleable EN)
  const hasStats =
    (Array.isArray(node.statsRu) && node.statsRu.length > 0) ||
    (Array.isArray(node.stats) && node.stats.length > 0);
  if (hasStats) {
    const statsBox = el("div", "insp-stats-box");
    const statsHead = el("div", "insp-stats-head");
    statsHead.appendChild(el("span", "insp-section-label", "Базовые свойства"));
    const toggleEnBtn = el(
      "button",
      "insp-en-toggle",
      state.showEnStats ? "Скрыть EN" : "Показать EN"
    );
    toggleEnBtn.type = "button";
    toggleEnBtn.addEventListener("click", () => {
      state.showEnStats = !state.showEnStats;
      renderInspector();
    });
    statsHead.appendChild(toggleEnBtn);
    statsBox.appendChild(statsHead);

    const ruList = el("ul", "insp-stats-list");
    const ruStats =
      Array.isArray(node.statsRu) && node.statsRu.length > 0 ? node.statsRu : node.stats || [];
    for (const line of ruStats) {
      ruList.appendChild(el("li", null, line));
    }
    statsBox.appendChild(ruList);

    if (state.showEnStats && Array.isArray(node.stats) && node.stats.length > 0) {
      const enWrap = el("div", "insp-stats-en");
      for (const line of node.stats) {
        enWrap.appendChild(el("div", null, line));
      }
      statsBox.appendChild(enWrap);
    }
    frag.appendChild(statsBox);
  }

  // Multi-Choice Options Panel
  if (node.isMultiChoice && Array.isArray(node.options) && node.options.length > 0) {
    const multiBox = el("div", "insp-multi-box");
    const multiHead = el("div", "insp-multi-head");
    multiHead.appendChild(
      el("div", "insp-multi-title", "Выбор 1 варианта (можно менять в любой момент)")
    );
    if (guide?.summary) {
      multiHead.appendChild(el("div", "insp-multi-summary", guide.summary));
    }
    multiBox.appendChild(multiHead);

    const currentChoice = state.choicesByNode[node.id] || null;
    const buildChoice = buildProgress?.choices?.[node.id] || null;

    for (const opt of node.options) {
      const idx = opt.index;
      const isChosen = currentChoice === idx;
      const optGuide = guide?.options?.[String(idx)] || null;
      const isDefault = guide?.defaultChoice === idx;
      const isBuildPick = buildChoice === idx;

      const card = el(
        "button",
        isChosen ? "insp-option-card is-selected" : "insp-option-card"
      );
      card.type = "button";
      card.setAttribute("aria-pressed", String(isChosen));

      const top = el("div", "insp-option-top");
      top.appendChild(el("span", "insp-option-num num", `[${idx}]`));
      if (optGuide?.tag) {
        top.appendChild(el("span", "insp-option-tag", optGuide.tag));
      }
      if (isBuildPick) {
        top.appendChild(el("span", "insp-option-default", "Выбор сборки"));
      } else if (isDefault) {
        top.appendChild(el("span", "insp-option-default", "Рекомендуемый"));
      }
      card.appendChild(top);

      const optRu =
        Array.isArray(opt.statsRu) && opt.statsRu.length > 0 ? opt.statsRu : opt.stats || [];
      for (const s of optRu) {
        card.appendChild(el("div", "insp-option-stat-ru", s));
      }
      if (state.showEnStats && Array.isArray(opt.stats) && opt.stats.length > 0) {
        for (const s of opt.stats) {
          card.appendChild(el("div", "insp-option-stat-en", s));
        }
      }
      if (optGuide?.advice) {
        card.appendChild(el("div", "insp-option-advice", `Для чего брать: ${optGuide.advice}`));
      }

      card.addEventListener("click", () => {
        state.choicesByNode[node.id] = idx;
        persistAtlasState();
        renderSvgTree();
        renderInspector();
        renderMultiChoiceStrip();
      });

      multiBox.appendChild(card);
    }

    frag.appendChild(multiBox);
  }

  panel.replaceChildren(frag);
}

/* ---------- Render: Bottom Multi-Choice Cheat Sheet ---------- */
function renderMultiChoiceStrip() {
  const tree = getCurrentTree();
  const grid = document.getElementById("atlas-multichoice-grid");
  const badge = document.getElementById("multichoice-count-badge");
  const section = document.getElementById("atlas-multichoice-section");
  if (!tree || !grid || !section) return;

  const multiNodes = tree.nodes.filter((n) => n.isMultiChoice);
  if (badge) badge.textContent = `${multiNodes.length} узлов`;

  if (multiNodes.length === 0) {
    section.classList.add("is-hidden");
    return;
  }
  section.classList.remove("is-hidden");

  const allocated = getAllocatedSet(tree.id);
  const frag = document.createDocumentFragment();

  for (const node of multiNodes) {
    const chosen = state.choicesByNode[node.id] || null;
    const guide = state.guidesData.multiChoiceGuides?.[node.id] || null;
    const isAlloc = allocated.has(node.id);

    const card = el("button", isAlloc ? "mc-card is-allocated" : "mc-card");
    card.type = "button";

    const top = el("div", "mc-card-top");
    const titles = el("div");
    titles.appendChild(el("div", "mc-card-title", node.name));
    if (node.nameRu && node.nameRu !== node.name) {
      titles.appendChild(el("div", "mc-card-ru", node.nameRu));
    }
    top.appendChild(titles);

    const choicePill = el(
      "span",
      chosen ? "mc-card-choice is-set num" : "mc-card-choice num",
      chosen ? `[${chosen}]` : `? / ${node.options.length}`
    );
    top.appendChild(choicePill);
    card.appendChild(top);

    const chosenOpt = chosen ? node.options.find((o) => o.index === chosen) : null;
    const previewText =
      chosenOpt?.statsRu?.[0] ||
      guide?.summary ||
      node.statsRu?.[0] ||
      node.stats?.[0] ||
      `${node.options.length} вариантов на выбор`;
    card.appendChild(el("div", "mc-card-desc", previewText));

    card.addEventListener("click", () => {
      state.selectedNodeId = node.id;
      centerOnNode(node.id);
      renderSvgTree();
      renderInspector();
      document
        .getElementById("atlas-canvas-wrap")
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    frag.appendChild(card);
  }

  grid.replaceChildren(frag);
}

/* ---------- Render: Masters 3x12 Panel ---------- */
function renderMastersPanel() {
  const grid = document.getElementById("masters-grid");
  const counterEl = document.getElementById("masters-counter");
  const summaryNameEl = document.getElementById("masters-summary-name");
  const summaryListEl = document.getElementById("masters-summary-list");
  if (!grid) return;

  const master = state.activeMaster;
  const selected = state.mastersSelected[master] || [];
  const selectedSet = new Set(selected);
  const masterItems = MASTERS_DATA.filter((item) => item.master === master);

  // Sync switcher buttons
  document.querySelectorAll("[data-master]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.getAttribute("data-master") === master);
  });
  document
    .getElementById("masters-lang-ru")
    ?.classList.toggle("is-active", state.mastersLang === "ru");
  document
    .getElementById("masters-lang-en")
    ?.classList.toggle("is-active", state.mastersLang === "en");

  if (counterEl) counterEl.textContent = `Выбрано: ${selected.length} / 4`;

  const gridFrag = document.createDocumentFragment();
  for (let row = 1; row <= 4; row++) {
    const rowEl = el("div", "master-row");
    const rowItems = masterItems.filter((item) => item.row === row);
    for (const item of rowItems) {
      const isSelected = selectedSet.has(item.nameEn);
      const card = el("button", isSelected ? "master-card is-selected" : "master-card");
      card.type = "button";
      card.setAttribute("aria-pressed", String(isSelected));

      const top = el("div", "master-card-top");
      const titles = el("div");
      const primaryTitle = state.mastersLang === "ru" ? item.nameRu : item.nameEn;
      const secondaryTitle = state.mastersLang === "ru" ? item.nameEn : item.nameRu;
      titles.appendChild(el("div", "master-card-title", primaryTitle));
      titles.appendChild(el("div", "master-card-sub", secondaryTitle));
      top.appendChild(titles);
      top.appendChild(el("span", "master-card-rowtag num", `Ряд ${row}`));
      card.appendChild(top);

      const statsList = el("ul", "master-card-stats");
      const statsArr = state.mastersLang === "ru" ? item.statsRu : item.statsEn;
      for (const line of statsArr) {
        statsList.appendChild(el("li", null, line));
      }
      card.appendChild(statsList);

      card.addEventListener("click", () => {
        const list = state.mastersSelected[master];
        const idx = list.indexOf(item.nameEn);
        if (idx !== -1) {
          list.splice(idx, 1);
        } else {
          if (list.length >= 4) {
            showToast("У мастера можно выбрать максимум 4 таланта");
            return;
          }
          list.push(item.nameEn);
        }
        persistMastersState();
        renderTabs();
        renderMastersPanel();
      });

      rowEl.appendChild(card);
    }
    gridFrag.appendChild(rowEl);
  }
  grid.replaceChildren(gridFrag);

  if (summaryNameEl) {
    const masterRu = masterItems[0]?.masterRu || master;
    summaryNameEl.textContent = `${masterRu} (${master})`;
  }

  if (summaryListEl) {
    const sumFrag = document.createDocumentFragment();
    if (selected.length === 0) {
      sumFrag.appendChild(
        el("div", "atlas-section-sub", "Пока не выбрано ни одного таланта. Кликните по карточкам выше или выберите пресет.")
      );
    } else {
      for (const nameEn of selected) {
        const item = masterItems.find((i) => i.nameEn === nameEn);
        if (!item) continue;
        const box = el("div", "master-summary-item");
        box.appendChild(el("strong", null, `${item.nameRu} (${item.nameEn})`));
        const stats = state.mastersLang === "ru" ? item.statsRu : item.statsEn;
        box.appendChild(el("div", null, stats.join(" · ")));
        sumFrag.appendChild(box);
      }
    }
    summaryListEl.replaceChildren(sumFrag);
  }
}

/* ---------- Full Tree Re-Render ---------- */
function renderAllTreeUI() {
  renderTabs();
  renderBuildsBar();
  renderSvgTree();
  renderInspector();
  renderMultiChoiceStrip();
}

/* ---------- Wire Static Controls ---------- */
function bindStaticControls() {
  const searchInput = document.getElementById("atlas-search-input");
  const searchClear = document.getElementById("atlas-search-clear");

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      state.searchQuery = searchInput.value;
      renderSvgTree();
    });
  }
  if (searchClear && searchInput) {
    searchClear.addEventListener("click", () => {
      searchInput.value = "";
      state.searchQuery = "";
      renderSvgTree();
      searchInput.focus();
    });
  }

  document.getElementById("zoom-in-btn")?.addEventListener("click", () => {
    zoomAtClientPoint(0.78);
  });
  document.getElementById("zoom-out-btn")?.addEventListener("click", () => {
    zoomAtClientPoint(1.28);
  });
  document.getElementById("zoom-fit-btn")?.addEventListener("click", () => {
    const tree = getCurrentTree();
    if (tree) fitTreeToView(tree);
  });

  document.getElementById("tree-reset-btn")?.addEventListener("click", () => {
    const tree = getCurrentTree();
    if (!tree) return;
    state.allocatedByTree[tree.id] = new Set(tree.startId ? [tree.startId] : []);
    persistAtlasState();
    showToast(`Дерево «${tree.nameRu}» сброшено`);
    renderAllTreeUI();
  });

  // Stepper controls
  document.getElementById("step-prev-btn")?.addEventListener("click", () => {
    const tree = getCurrentTree();
    const build = getActiveBuild();
    if (!tree || !build || state.buildStepCount <= 1) return;
    state.buildStepCount -= 1;
    const progress = getBuildProgressState(tree, build, state.buildStepCount);
    if (progress.currentStepNodeId) {
      state.selectedNodeId = progress.currentStepNodeId;
      centerOnNode(progress.currentStepNodeId);
    }
    renderAllTreeUI();
  });

  document.getElementById("step-next-btn")?.addEventListener("click", () => {
    const tree = getCurrentTree();
    const build = getActiveBuild();
    const total = Array.isArray(build?.order) ? build.order.length : 0;
    if (!tree || !build || state.buildStepCount >= total) return;
    state.buildStepCount += 1;
    const progress = getBuildProgressState(tree, build, state.buildStepCount);
    if (progress.currentStepNodeId) {
      state.selectedNodeId = progress.currentStepNodeId;
      centerOnNode(progress.currentStepNodeId);
    }
    renderAllTreeUI();
  });

  document.getElementById("step-show-all-btn")?.addEventListener("click", () => {
    const tree = getCurrentTree();
    const build = getActiveBuild();
    if (!tree || !build) return;
    state.buildStepCount = Array.isArray(build.order) ? build.order.length : 0;
    fitTreeToView(tree);
    renderAllTreeUI();
  });

  document.getElementById("step-apply-btn")?.addEventListener("click", () => {
    const tree = getCurrentTree();
    const build = getActiveBuild();
    if (!tree || !build) return;
    const full = getBuildProgressState(tree, build, build.order?.length || 0);
    state.allocatedByTree[tree.id] = new Set(full.allocated);
    for (const [nodeId, choiceIdx] of Object.entries(full.choices)) {
      state.choicesByNode[nodeId] = choiceIdx;
    }
    persistAtlasState();
    showToast(`Сборка «${build.title}» применена к вашему дереву`);
    renderAllTreeUI();
  });

  document.getElementById("step-clear-btn")?.addEventListener("click", () => {
    state.activeBuildId = null;
    state.buildStepCount = 0;
    renderAllTreeUI();
  });

  // Masters controls
  document.querySelectorAll("[data-master]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = btn.getAttribute("data-master");
      if (m) {
        state.activeMaster = m;
        renderMastersPanel();
      }
    });
  });

  document.getElementById("masters-lang-ru")?.addEventListener("click", () => {
    state.mastersLang = "ru";
    renderMastersPanel();
  });
  document.getElementById("masters-lang-en")?.addEventListener("click", () => {
    state.mastersLang = "en";
    renderMastersPanel();
  });

  document.querySelectorAll("[data-master-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-master-preset");
      const preset = key ? MASTER_PRESETS[key] : null;
      if (!preset) return;
      state.activeMaster = preset.master;
      state.mastersSelected[preset.master] = [...preset.nodes];
      persistMastersState();
      renderTabs();
      renderMastersPanel();
      showToast(`Применён пресет для ${preset.master}`);
    });
  });

  document.getElementById("masters-reset-btn")?.addEventListener("click", () => {
    state.mastersSelected[state.activeMaster] = [];
    persistMastersState();
    renderTabs();
    renderMastersPanel();
    showToast("Выбор мастера сброшен");
  });
}

/* ---------- Bootstrap ---------- */
async function initAtlasApp() {
  const statusBanner = document.getElementById("atlas-status-banner");
  loadMastersState();
  bindStaticControls();
  setupCanvasInteractions();

  try {
    const [atlasRes, guidesRes] = await Promise.all([
      fetch("./data/atlas-1.0.json"),
      fetch("./data/atlas-guides.json").catch(() => null)
    ]);

    if (!atlasRes.ok) {
      throw new Error(`Не удалось загрузить data/atlas-1.0.json (HTTP ${atlasRes.status})`);
    }
    state.atlasData = await atlasRes.json();

    if (guidesRes && guidesRes.ok) {
      try {
        const parsedGuides = await guidesRes.json();
        state.guidesData = {
          multiChoiceGuides:
            parsedGuides?.multiChoiceGuides && typeof parsedGuides.multiChoiceGuides === "object"
              ? parsedGuides.multiChoiceGuides
              : {},
          builds: Array.isArray(parsedGuides?.builds) ? parsedGuides.builds : []
        };
      } catch {
        state.guidesData = { multiChoiceGuides: {}, builds: [] };
      }
    }

    let totalNodes = 0;
    let totalMulti = 0;
    for (const tree of state.atlasData.trees || []) {
      state.treesById.set(tree.id, tree);
      state.nodesByTreeId.set(tree.id, new Map(tree.nodes.map((n) => [n.id, n])));
      totalNodes += tree.nodes.length;
      totalMulti += tree.multiChoiceCount || 0;
    }

    const summaryBadge = document.getElementById("atlas-summary-badge");
    if (summaryBadge) {
      summaryBadge.textContent = `${state.treesById.size} деревьев · ${totalNodes} узлов · ${totalMulti} мульти-нод`;
    }

    // Load & normalize persisted state
    const rawSaved = safeReadStorage(ATLAS_STORAGE_KEY);
    const normalized = normalizePersistedAtlasState(rawSaved, state.atlasData);
    for (const [treeId, ids] of Object.entries(normalized.allocatedByTree)) {
      state.allocatedByTree[treeId] = new Set(ids);
    }
    state.choicesByNode = { ...normalized.choicesByNode };

    // Open initial tree from URL hash (#abyss, #ritual, #masters) or default "global"
    const hashTab = window.location.hash.replace(/^#/, "").trim();
    const initialTab =
      hashTab === "masters" || state.treesById.has(hashTab) ? hashTab : "global";
    switchTab(initialTab);
  } catch (err) {
    if (statusBanner) {
      statusBanner.textContent = `Ошибка загрузки Атласа 1.0: ${err instanceof Error ? err.message : String(err)}`;
      statusBanner.classList.remove("is-hidden");
    }
  }
}

document.addEventListener("DOMContentLoaded", initAtlasApp);
