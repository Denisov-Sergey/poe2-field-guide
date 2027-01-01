export const ATLAS_STORAGE_KEY = "poe2_fg_atlas_v2";

function normalizeText(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/ё/g, "е");
}

function getNodeFromLookup(nodesById, id) {
  if (!nodesById || id == null) return null;
  if (nodesById instanceof Map) return nodesById.get(id) ?? null;
  return Object.prototype.hasOwnProperty.call(nodesById, id) ? nodesById[id] : null;
}

function buildNodesMap(tree) {
  const map = new Map();
  if (!tree || !Array.isArray(tree.nodes)) return map;
  for (const node of tree.nodes) {
    if (node && typeof node.id === "string") {
      map.set(node.id, node);
    }
  }
  return map;
}

/**
 * Builds an SVG path string (`d` attribute) for an atlas tree edge.
 * Supports both orbital `arc` edges and straight `line` edges.
 */
export function buildEdgeSvgPath(edge, nodesById) {
  if (!edge || !nodesById) return "";
  const from = getNodeFromLookup(nodesById, edge.from);
  const to = getNodeFromLookup(nodesById, edge.to);
  if (!from || !to) return "";

  const x1 = Number(from.x);
  const y1 = Number(from.y);
  const x2 = Number(to.x);
  const y2 = Number(to.y);
  if (
    !Number.isFinite(x1) ||
    !Number.isFinite(y1) ||
    !Number.isFinite(x2) ||
    !Number.isFinite(y2)
  ) {
    return "";
  }

  if (edge.type === "arc") {
    const r = Number(edge.r);
    if (Number.isFinite(r) && r > 0) {
      const largeArc = edge.largeArc ? 1 : 0;
      const sweep = edge.sweep ? 1 : 0;
      return `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} ${sweep} ${x2} ${y2}`;
    }
  }

  return `M ${x1} ${y1} L ${x2} ${y2}`;
}

/**
 * Multi-source BFS from all currently allocated nodes (always including tree.startId)
 * to `targetId`. Returns the minimal ordered array of new node IDs to allocate
 * (ending with `targetId`), or [] if already allocated or unreachable.
 */
export function findShortestPath(tree, allocatedSet, targetId) {
  if (!tree || !targetId) return [];
  const nodesById = buildNodesMap(tree);
  if (!nodesById.has(targetId)) return [];

  const allocated = new Set();
  if (tree.startId && nodesById.has(tree.startId)) {
    allocated.add(tree.startId);
  }
  if (allocatedSet) {
    for (const id of allocatedSet) {
      if (nodesById.has(id)) allocated.add(id);
    }
  }

  if (allocated.has(targetId)) return [];

  const queue = [];
  const visited = new Set();
  const parent = new Map();

  for (const id of allocated) {
    queue.push(id);
    visited.add(id);
  }

  let head = 0;
  let found = false;
  while (head < queue.length) {
    const currentId = queue[head++];
    const currentNode = nodesById.get(currentId);
    const neighbors = Array.isArray(currentNode?.neighbors) ? currentNode.neighbors : [];
    for (const nextId of neighbors) {
      if (!nodesById.has(nextId) || visited.has(nextId)) continue;
      visited.add(nextId);
      parent.set(nextId, currentId);
      if (nextId === targetId) {
        found = true;
        break;
      }
      queue.push(nextId);
    }
    if (found) break;
  }

  if (!found) return [];

  const path = [];
  let cursor = targetId;
  while (cursor != null && !allocated.has(cursor)) {
    path.push(cursor);
    cursor = parent.get(cursor);
  }
  path.reverse();
  return path;
}

/**
 * Removes `targetId` (except `tree.startId`) and prunes any nodes that lose
 * connectivity to `tree.startId` via BFS over remaining allocated nodes.
 */
export function removeNodeKeepingConnected(tree, allocatedSet, targetId) {
  const nodesById = buildNodesMap(tree);
  const startId = tree?.startId;
  const remaining = new Set();

  if (allocatedSet) {
    for (const id of allocatedSet) {
      if (nodesById.has(id)) remaining.add(id);
    }
  }
  if (startId && nodesById.has(startId)) {
    remaining.add(startId);
  }

  if (!targetId || targetId === startId || !remaining.has(targetId)) {
    return remaining;
  }

  remaining.delete(targetId);

  if (!startId || !remaining.has(startId)) {
    return new Set();
  }

  const connected = new Set([startId]);
  const queue = [startId];
  let head = 0;

  while (head < queue.length) {
    const currentId = queue[head++];
    const currentNode = nodesById.get(currentId);
    const neighbors = Array.isArray(currentNode?.neighbors) ? currentNode.neighbors : [];
    for (const nextId of neighbors) {
      if (remaining.has(nextId) && !connected.has(nextId)) {
        connected.add(nextId);
        queue.push(nextId);
      }
    }
  }

  return connected;
}

/**
 * Computes step-by-step build overlay state for `stepCount` steps (0..build.order.length).
 * Returns `{ allocated: Set, stepNumbers: Map<nodeId, stepIdx>, choices: Object, currentStepNodeId }`.
 */
export function getBuildProgressState(tree, build, stepCount) {
  const nodesById = buildNodesMap(tree);
  const allocated = new Set();
  const stepNumbers = new Map();
  const choices = {};

  if (tree?.startId && nodesById.has(tree.startId)) {
    allocated.add(tree.startId);
  }

  const rawOrder = Array.isArray(build?.order) ? build.order : [];
  const validOrder = [];
  const seenInOrder = new Set();
  for (const id of rawOrder) {
    const nodeId = String(id);
    if (nodesById.has(nodeId) && !seenInOrder.has(nodeId)) {
      seenInOrder.add(nodeId);
      validOrder.push(nodeId);
    }
  }

  const requestedSteps = Number.isFinite(Number(stepCount))
    ? Math.floor(Number(stepCount))
    : validOrder.length;
  const clampedSteps = Math.max(0, Math.min(requestedSteps, validOrder.length));

  let currentStepNodeId = null;
  for (let i = 0; i < clampedSteps; i++) {
    const nodeId = validOrder[i];
    allocated.add(nodeId);
    stepNumbers.set(nodeId, i + 1);
    currentStepNodeId = nodeId;
  }

  if (build?.choices && typeof build.choices === "object") {
    for (const [nodeId, rawChoice] of Object.entries(build.choices)) {
      if (!allocated.has(nodeId)) continue;
      const node = nodesById.get(nodeId);
      const choiceIdx = Number(rawChoice);
      if (
        node?.isMultiChoice &&
        Array.isArray(node.options) &&
        Number.isInteger(choiceIdx) &&
        choiceIdx >= 1 &&
        choiceIdx <= node.options.length
      ) {
        choices[nodeId] = choiceIdx;
      }
    }
  }

  return {
    allocated,
    stepNumbers,
    choices,
    currentStepNodeId
  };
}

const DEFAULT_STAGE_META = [
  { id: 1, label: "Этап 1 · Старт", shortLabel: "1-я очередь" },
  { id: 2, label: "Этап 2 · Разгон", shortLabel: "2-я очередь" },
  { id: 3, label: "Этап 3 · Докачка до 100%", shortLabel: "Докачка" }
];

/**
 * Normalizes `build.stages` into `[{ id, label, shortLabel, fromStep, uptoStep, why }]`.
 * Falls back to 3 equal stages (or 1 stage when `order.length <= 3`) if `build.stages` is missing or invalid.
 */
export function normalizeBuildStages(build) {
  const orderLen = Array.isArray(build?.order) ? build.order.length : 0;
  if (orderLen <= 0) return [];

  if (Array.isArray(build?.stages) && build.stages.length > 0) {
    const normalized = [];
    let valid = true;
    for (let i = 0; i < build.stages.length; i++) {
      const raw = build.stages[i];
      if (!raw || typeof raw !== "object") {
        valid = false;
        break;
      }
      const fromStep = Math.floor(Number(raw.fromStep));
      const uptoStep = Math.floor(Number(raw.uptoStep));
      if (!Number.isFinite(fromStep) || !Number.isFinite(uptoStep) || fromStep < 1 || uptoStep < fromStep) {
        valid = false;
        break;
      }
      const fallbackMeta = DEFAULT_STAGE_META[Math.min(i, DEFAULT_STAGE_META.length - 1)];
      const rawId = Math.floor(Number(raw.id));
      const id = Number.isFinite(rawId) && rawId >= 1 ? rawId : i + 1;
      normalized.push({
        id,
        label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : fallbackMeta.label,
        shortLabel:
          typeof raw.shortLabel === "string" && raw.shortLabel.trim()
            ? raw.shortLabel.trim()
            : fallbackMeta.shortLabel,
        fromStep,
        uptoStep: Math.min(uptoStep, orderLen),
        why: typeof raw.why === "string" ? raw.why.trim() : ""
      });
    }
    if (valid && normalized.length > 0) {
      return normalized;
    }
  }

  if (orderLen <= 3) {
    return [
      {
        id: 1,
        label: DEFAULT_STAGE_META[0].label,
        shortLabel: DEFAULT_STAGE_META[0].shortLabel,
        fromStep: 1,
        uptoStep: orderLen,
        why: ""
      }
    ];
  }

  const s1End = Math.ceil(orderLen / 3);
  const s2End = Math.ceil((orderLen * 2) / 3);
  return [
    {
      id: 1,
      label: DEFAULT_STAGE_META[0].label,
      shortLabel: DEFAULT_STAGE_META[0].shortLabel,
      fromStep: 1,
      uptoStep: s1End,
      why: ""
    },
    {
      id: 2,
      label: DEFAULT_STAGE_META[1].label,
      shortLabel: DEFAULT_STAGE_META[1].shortLabel,
      fromStep: s1End + 1,
      uptoStep: s2End,
      why: ""
    },
    {
      id: 3,
      label: DEFAULT_STAGE_META[2].label,
      shortLabel: DEFAULT_STAGE_META[2].shortLabel,
      fromStep: s2End + 1,
      uptoStep: orderLen,
      why: ""
    }
  ];
}

/**
 * Returns the normalized stage object for a 1-based `stepNum` (`1..build.order.length`),
 * or `null` if out of range.
 */
export function getBuildStageForStep(build, stepNum) {
  const num = Number(stepNum);
  if (!Number.isInteger(num) || num < 1) return null;

  const orderLen = Array.isArray(build?.order) ? build.order.length : 0;
  if (orderLen <= 0 || num > orderLen) return null;

  const stages = normalizeBuildStages(build);
  if (stages.length === 0) return null;

  for (const stage of stages) {
    if (num >= stage.fromStep && num <= stage.uptoStep) {
      return stage;
    }
  }
  return stages.find((s) => num <= s.uptoStep) || stages[stages.length - 1];
}

/**
 * Applies a build up to `uptoStep` (inclusive), returning `{ allocated: Set, choices: Object }`
 * containing only `tree.startId` + `build.order.slice(0, uptoStep)` and valid choices for those nodes.
 */
export function applyBuildUpToStep(tree, build, uptoStep) {
  const progress = getBuildProgressState(tree, build, uptoStep);
  return {
    allocated: progress.allocated,
    choices: progress.choices
  };
}

/**
 * Searches nodes in `tree` by EN/RU name, EN/RU stats, and all multi-choice option texts.
 * Normalizes `ё -> е`, case-insensitive. Returns a Set of matched node IDs.
 */
export function searchTreeNodes(tree, query) {
  const matched = new Set();
  if (!tree || !Array.isArray(tree.nodes)) return matched;

  const q = normalizeText(query).trim();
  if (!q) return matched;

  for (const node of tree.nodes) {
    if (!node || typeof node.id !== "string") continue;
    const parts = [node.name, node.nameRu];
    if (Array.isArray(node.stats)) parts.push(...node.stats);
    if (Array.isArray(node.statsRu)) parts.push(...node.statsRu);
    if (Array.isArray(node.options)) {
      for (const opt of node.options) {
        if (Array.isArray(opt?.stats)) parts.push(...opt.stats);
        if (Array.isArray(opt?.statsRu)) parts.push(...opt.statsRu);
      }
    }
    const haystack = normalizeText(parts.join(" "));
    if (haystack.includes(q)) {
      matched.add(node.id);
    }
  }

  return matched;
}

/**
 * Safely normalizes persisted atlas state from localStorage (`poe2_fg_atlas_v2`),
 * keeping only valid tree/node IDs, always ensuring `tree.startId`, and validating
 * multi-choice option indices (`1..node.options.length`).
 */
export function normalizePersistedAtlasState(raw, atlasData) {
  const allocatedByTree = {};
  const choicesByNode = {};
  const multiChoiceNodes = new Map();

  const trees = Array.isArray(atlasData?.trees) ? atlasData.trees : [];
  const rawAllocated =
    raw && typeof raw === "object" && raw.allocatedByTree && typeof raw.allocatedByTree === "object"
      ? raw.allocatedByTree
      : {};
  const rawChoices =
    raw && typeof raw === "object" && raw.choicesByNode && typeof raw.choicesByNode === "object"
      ? raw.choicesByNode
      : {};

  for (const tree of trees) {
    if (!tree || typeof tree.id !== "string") continue;
    const nodesById = buildNodesMap(tree);
    for (const node of nodesById.values()) {
      if (node.isMultiChoice && Array.isArray(node.options) && node.options.length > 0) {
        multiChoiceNodes.set(node.id, node);
      }
    }

    const validIds = [];
    const seen = new Set();
    if (tree.startId && nodesById.has(tree.startId)) {
      validIds.push(tree.startId);
      seen.add(tree.startId);
    }

    const savedList = Array.isArray(rawAllocated[tree.id]) ? rawAllocated[tree.id] : [];
    for (const item of savedList) {
      if (typeof item !== "string") continue;
      if (nodesById.has(item) && !seen.has(item)) {
        validIds.push(item);
        seen.add(item);
      }
    }
    allocatedByTree[tree.id] = validIds;
  }

  for (const [nodeId, rawIdx] of Object.entries(rawChoices)) {
    const node = multiChoiceNodes.get(nodeId);
    if (!node) continue;
    const idx = Number(rawIdx);
    if (Number.isInteger(idx) && idx >= 1 && idx <= node.options.length) {
      choicesByNode[nodeId] = idx;
    }
  }

  return {
    allocatedByTree,
    choicesByNode
  };
}
