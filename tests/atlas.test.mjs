import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildEdgeSvgPath,
  findShortestPath,
  removeNodeKeepingConnected,
  getBuildProgressState,
  normalizeBuildStages,
  getBuildStageForStep,
  applyBuildUpToStep,
  searchTreeNodes,
  normalizePersistedAtlasState
} from "../assets/js/atlas-engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ATLAS_DATA = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../data/atlas-1.0.json"), "utf8")
);

function getTree(id) {
  const tree = ATLAS_DATA.trees.find((t) => t.id === id);
  assert.ok(tree, `Tree "${id}" must exist in data/atlas-1.0.json`);
  return tree;
}

function indexNodes(tree) {
  return new Map(tree.nodes.map((n) => [n.id, n]));
}

test("buildEdgeSvgPath builds exact SVG arc path for real ritual and breach arc edges", () => {
  const ritual = getTree("ritual");
  const ritualNodes = indexNodes(ritual);
  const arcEdge = ritual.edges.find((e) => e.type === "arc");
  assert.ok(arcEdge, "ritual must have arc edges");

  const from = ritualNodes.get(arcEdge.from);
  const to = ritualNodes.get(arcEdge.to);
  const d = buildEdgeSvgPath(arcEdge, ritualNodes);
  assert.equal(
    d,
    `M ${from.x} ${from.y} A ${arcEdge.r} ${arcEdge.r} 0 ${arcEdge.largeArc} ${arcEdge.sweep} ${to.x} ${to.y}`
  );

  const breach = getTree("breach");
  const breachNodes = indexNodes(breach);
  for (const edge of breach.edges) {
    const pathStr = buildEdgeSvgPath(edge, breachNodes);
    assert.match(pathStr, /^M -?\d+(\.\d+)? -?\d+(\.\d+)? A \d+(\.\d+)? \d+(\.\d+)? 0 [01] [01] -?\d+(\.\d+)? -?\d+(\.\d+)?$/);
  }
});

test("buildEdgeSvgPath builds exact SVG line path and guards invalid coordinates", () => {
  const abyss = getTree("abyss");
  const abyssNodes = indexNodes(abyss);
  const lineEdge = abyss.edges.find((e) => e.type === "line");
  assert.ok(lineEdge, "abyss must have line edges");

  const from = abyssNodes.get(lineEdge.from);
  const to = abyssNodes.get(lineEdge.to);
  assert.equal(buildEdgeSvgPath(lineEdge, abyssNodes), `M ${from.x} ${from.y} L ${to.x} ${to.y}`);

  // Guard: missing node or invalid coords
  assert.equal(buildEdgeSvgPath({ from: "nonexistent", to: lineEdge.to, type: "line" }, abyssNodes), "");
  const brokenMap = new Map([
    ["a", { id: "a", x: NaN, y: 10 }],
    ["b", { id: "b", x: 20, y: 30 }]
  ]);
  assert.equal(buildEdgeSvgPath({ from: "a", to: "b", type: "line" }, brokenMap), "");

  // Guard: arc with invalid radius falls back to straight line
  const validMap = new Map([
    ["a", { id: "a", x: 0, y: 0 }],
    ["b", { id: "b", x: 100, y: 50 }]
  ]);
  assert.equal(buildEdgeSvgPath({ from: "a", to: "b", type: "arc", r: 0, largeArc: 0, sweep: 1 }, validMap), "M 0 0 L 100 50");
});

test("findShortestPath finds minimal path on real abyss tree to Lord of the Pit (35469)", () => {
  const abyss = getTree("abyss");
  const nodesById = indexNodes(abyss);
  const allocated = new Set([abyss.startId]);

  const pathToLotp = findShortestPath(abyss, allocated, "35469");
  assert.ok(pathToLotp.length >= 2, "path to 35469 must have at least 2 nodes");
  assert.equal(pathToLotp[pathToLotp.length - 1], "35469");
  assert.ok(!pathToLotp.includes(abyss.startId), "startId is already allocated");

  // Verify every step is connected to the previous node (or startId for the first step)
  let prev = abyss.startId;
  for (const nodeId of pathToLotp) {
    const prevNode = nodesById.get(prev);
    assert.ok(prevNode.neighbors.includes(nodeId), `node ${nodeId} must be adjacent to ${prev}`);
    prev = nodeId;
  }

  // When first node is already allocated, path shrinks by 1
  const partialAllocated = new Set([abyss.startId, pathToLotp[0]]);
  const shorterPath = findShortestPath(abyss, partialAllocated, "35469");
  assert.deepEqual(shorterPath, pathToLotp.slice(1));

  // Already allocated target returns empty path
  assert.deepEqual(findShortestPath(abyss, new Set([abyss.startId, "35469"]), "35469"), []);
  // Unknown target returns empty path
  assert.deepEqual(findShortestPath(abyss, allocated, "99999999"), []);
});

test("removeNodeKeepingConnected never removes startId and prunes disconnected islands", () => {
  const abyss = getTree("abyss");
  const startNode = abyss.nodes.find((n) => n.id === abyss.startId);
  const pathToLotp = findShortestPath(abyss, new Set([abyss.startId]), "35469");

  // Also allocate one independent neighbor of startId not in pathToLotp
  const sideNeighbor = startNode.neighbors.find((nid) => nid !== pathToLotp[0]);
  assert.ok(sideNeighbor, "abyss start must have another neighbor");

  const allocated = new Set([abyss.startId, sideNeighbor, ...pathToLotp]);

  // Cannot remove startId
  const afterStartAttempt = removeNodeKeepingConnected(abyss, allocated, abyss.startId);
  assert.equal(afterStartAttempt.size, allocated.size);
  assert.ok(afterStartAttempt.has(abyss.startId));

  // Removing bridge node pathToLotp[0] must prune the entire branch to 35469, keeping startId & sideNeighbor
  const afterBridgeRemove = removeNodeKeepingConnected(abyss, allocated, pathToLotp[0]);
  assert.ok(afterBridgeRemove.has(abyss.startId));
  assert.ok(afterBridgeRemove.has(sideNeighbor));
  assert.ok(!afterBridgeRemove.has(pathToLotp[0]));
  assert.ok(!afterBridgeRemove.has("35469"));
});

test("getBuildProgressState builds step-by-step allocation, step numbers, and active choices", () => {
  const abyss = getTree("abyss");
  const pathToLotp = findShortestPath(abyss, new Set([abyss.startId]), "35469");
  const sampleBuild = {
    id: "test-abyss",
    tree: "abyss",
    order: pathToLotp,
    choices: { "35469": 3 }
  };

  // Step 0: only startId allocated, no step numbers
  const step0 = getBuildProgressState(abyss, sampleBuild, 0);
  assert.deepEqual([...step0.allocated], [abyss.startId]);
  assert.equal(step0.stepNumbers.size, 0);
  assert.equal(step0.currentStepNodeId, null);
  assert.deepEqual(step0.choices, {});

  // Step 2: startId + first 2 nodes, choice for 35469 not yet active if 35469 is later
  const step2 = getBuildProgressState(abyss, sampleBuild, 2);
  assert.ok(step2.allocated.has(abyss.startId));
  assert.ok(step2.allocated.has(pathToLotp[0]));
  assert.ok(step2.allocated.has(pathToLotp[1]));
  assert.equal(step2.stepNumbers.get(pathToLotp[0]), 1);
  assert.equal(step2.stepNumbers.get(pathToLotp[1]), 2);
  assert.equal(step2.currentStepNodeId, pathToLotp[1]);

  // Full step: includes 35469 and its choice = 3
  const stepFull = getBuildProgressState(abyss, sampleBuild, pathToLotp.length + 5);
  assert.ok(stepFull.allocated.has("35469"));
  assert.equal(stepFull.stepNumbers.get("35469"), pathToLotp.length);
  assert.equal(stepFull.currentStepNodeId, "35469");
  assert.equal(stepFull.choices["35469"], 3);
});

test("searchTreeNodes matches EN name, RU name, yo/ye normalization, stats, and multi-choice options", () => {
  const abyss = getTree("abyss");

  assert.equal(searchTreeNodes(abyss, "   ").size, 0);

  // EN name
  assert.ok(searchTreeNodes(abyss, "Lord of the Pit").has("35469"));
  // RU name (case-insensitive)
  assert.ok(searchTreeNodes(abyss, "повелитель ямы").has("35469"));
  // Option EN text
  assert.ok(searchTreeNodes(abyss, "additional Abyss").has("35469"));
  // Option RU text
  assert.ok(searchTreeNodes(abyss, "разбросаны по областям").has("35469"));

  // yo -> ye normalization (e.g. searching with ё matches е and vice versa)
  const ritual = getTree("ritual");
  const nodeWithYo = ritual.nodes.find((n) =>
    `${n.nameRu} ${(n.statsRu || []).join(" ")}`.toLowerCase().includes("ё")
  );
  if (nodeWithYo) {
    const sampleWordWithYo = `${nodeWithYo.nameRu} ${(nodeWithYo.statsRu || []).join(" ")}`
      .split(/\s+/)
      .find((w) => w.toLowerCase().includes("ё"))
      .replace(/[^\p{L}]/gu, "");
    const replacedWithYe = sampleWordWithYo.replace(/ё/gi, "е");
    assert.ok(
      searchTreeNodes(ritual, replacedWithYe).has(nodeWithYo.id),
      `query "${replacedWithYe}" should match node "${nodeWithYo.nameRu}" containing ё`
    );
  }
  // Reverse check: searching "повелитель" with ё in "пё..." won't match, but searching "деревья" -> "е" matches
  const nodeWithYe = abyss.nodes.find((n) => n.id === "35469");
  assert.ok(searchTreeNodes(abyss, "ПОВЁЛИТЁЛЬ ЯМЫ".replace(/ПОВЁЛИТЁЛЬ/, "ПОВЕЛИТЕЛЬ")).has(nodeWithYe.id));
  // Direct yo->ye check on "Бездны" -> "Бёздны"
  assert.ok(searchTreeNodes(abyss, "провалы бёздны").has("35469"));
});

test("normalizePersistedAtlasState keeps valid nodes/choices, ensures startId, and drops corrupt entries", () => {
  const raw = {
    allocatedByTree: {
      abyss: ["35469", "999999", "35469", null],
      nonexistentTree: ["123"]
    },
    choicesByNode: {
      "35469": 2,
      "3240": 1, // not multi-choice -> must be dropped
      "25703": 1, // start node -> must be dropped
      "999999": 1 // nonexistent node -> must be dropped
    }
  };

  // Also test out-of-range option index
  const rawOutOfRange = {
    allocatedByTree: { abyss: ["63227"] },
    choicesByNode: { "35469": 99 }
  };

  const normalized = normalizePersistedAtlasState(raw, ATLAS_DATA);
  assert.ok(normalized.allocatedByTree.abyss.includes("63227"), "startId always ensured");
  assert.ok(normalized.allocatedByTree.abyss.includes("35469"), "valid node kept");
  assert.ok(!normalized.allocatedByTree.abyss.includes("999999"), "unknown node dropped");
  assert.equal(
    normalized.allocatedByTree.abyss.filter((id) => id === "35469").length,
    1,
    "duplicates removed"
  );
  assert.equal(normalized.allocatedByTree.nonexistentTree, undefined, "unknown tree dropped");
  assert.equal(normalized.choicesByNode["35469"], 2, "valid multi-choice index kept");
  assert.equal(normalized.choicesByNode["3240"], undefined, "non-multi-choice node dropped");
  assert.equal(normalized.choicesByNode["999999"], undefined, "unknown node choice dropped");

  const normalizedOor = normalizePersistedAtlasState(rawOutOfRange, ATLAS_DATA);
  assert.equal(normalizedOor.choicesByNode["35469"], undefined, "out-of-range option index dropped");

  // Resilient to null / garbage
  const emptyNorm = normalizePersistedAtlasState(null, ATLAS_DATA);
  for (const tree of ATLAS_DATA.trees) {
    assert.deepEqual(emptyNorm.allocatedByTree[tree.id], [tree.startId]);
  }
  assert.deepEqual(emptyNorm.choicesByNode, {});
});

test("normalizeBuildStages uses valid explicit build.stages and falls back cleanly when omitted", () => {
  const explicitBuild = {
    id: "explicit-3",
    order: Array.from({ length: 36 }, (_, i) => `n${i + 1}`),
    stages: [
      { id: 1, label: "Этап 1 · Старт", shortLabel: "1-я очередь", fromStep: 1, uptoStep: 12, why: "Базовый темп" },
      { id: 2, label: "Этап 2 · Разгон", shortLabel: "2-я очередь", fromStep: 13, uptoStep: 24, why: "Редкость и паки" },
      { id: 3, label: "Этап 3 · Докачка до 100%", shortLabel: "Докачка", fromStep: 25, uptoStep: 36, why: "Остаток дерева" }
    ]
  };
  const explicitStages = normalizeBuildStages(explicitBuild);
  assert.equal(explicitStages.length, 3);
  assert.deepEqual(explicitStages[0], {
    id: 1,
    label: "Этап 1 · Старт",
    shortLabel: "1-я очередь",
    fromStep: 1,
    uptoStep: 12,
    why: "Базовый темп"
  });
  assert.equal(explicitStages[2].uptoStep, 36);

  // Fallback when stages omitted (order length > 3 -> 3 stages covering 1..order.length)
  const fallbackBuild = {
    id: "fallback-10",
    order: Array.from({ length: 10 }, (_, i) => `n${i + 1}`)
  };
  const fbStages = normalizeBuildStages(fallbackBuild);
  assert.equal(fbStages.length, 3);
  assert.equal(fbStages[0].id, 1);
  assert.equal(fbStages[0].fromStep, 1);
  assert.equal(fbStages[1].id, 2);
  assert.equal(fbStages[1].fromStep, fbStages[0].uptoStep + 1);
  assert.equal(fbStages[2].id, 3);
  assert.equal(fbStages[2].fromStep, fbStages[1].uptoStep + 1);
  assert.equal(fbStages[2].uptoStep, 10);

  // Short build (order.length <= 3 -> 1 stage)
  const shortStages = normalizeBuildStages({ order: ["a", "b", "c"] });
  assert.equal(shortStages.length, 1);
  assert.equal(shortStages[0].id, 1);
  assert.equal(shortStages[0].fromStep, 1);
  assert.equal(shortStages[0].uptoStep, 3);

  // Empty build
  assert.deepEqual(normalizeBuildStages({ order: [] }), []);
});

test("getBuildStageForStep maps step numbers across all 3 stage boundaries and guards out-of-range", () => {
  const build = {
    id: "stage-bounds",
    order: Array.from({ length: 36 }, (_, i) => `n${i + 1}`),
    stages: [
      { id: 1, label: "Этап 1 · Старт", shortLabel: "1-я очередь", fromStep: 1, uptoStep: 12, why: "Старт" },
      { id: 2, label: "Этап 2 · Разгон", shortLabel: "2-я очередь", fromStep: 13, uptoStep: 24, why: "Разгон" },
      { id: 3, label: "Этап 3 · Докачка до 100%", shortLabel: "Докачка", fromStep: 25, uptoStep: 36, why: "Докачка" }
    ]
  };

  assert.equal(getBuildStageForStep(build, 1)?.id, 1);
  assert.equal(getBuildStageForStep(build, 12)?.id, 1);
  assert.equal(getBuildStageForStep(build, 13)?.id, 2);
  assert.equal(getBuildStageForStep(build, 24)?.id, 2);
  assert.equal(getBuildStageForStep(build, 25)?.id, 3);
  assert.equal(getBuildStageForStep(build, 36)?.id, 3);

  assert.equal(getBuildStageForStep(build, 0), null);
  assert.equal(getBuildStageForStep(build, -3), null);
  assert.equal(getBuildStageForStep(build, 37), null);
  assert.equal(getBuildStageForStep(build, NaN), null);
});

test("applyBuildUpToStep applies partial stage or full 100% build and filters choices to allocated nodes only", () => {
  const abyss = getTree("abyss");
  const multiNodes = abyss.nodes.filter((n) => n.isMultiChoice);
  assert.ok(multiNodes.length >= 2, "abyss must have at least 2 multi-choice nodes");

  // Build a deterministic order containing all non-start nodes, putting first multi-node early and second late
  const firstMulti = multiNodes[0];
  const lastMulti = multiNodes[multiNodes.length - 1];
  const middleNodes = abyss.nodes
    .filter((n) => n.id !== abyss.startId && n.id !== firstMulti.id && n.id !== lastMulti.id)
    .map((n) => n.id);
  const fullOrder = [firstMulti.id, ...middleNodes, lastMulti.id];

  const sampleBuild = {
    id: "abyss-full-test",
    tree: "abyss",
    order: fullOrder,
    choices: {
      [firstMulti.id]: 1,
      [lastMulti.id]: 2
    }
  };

  // Partial application (Stage 1: first 5 steps -> includes firstMulti, excludes lastMulti)
  const stage1 = applyBuildUpToStep(abyss, sampleBuild, 5);
  assert.ok(stage1.allocated instanceof Set);
  assert.ok(stage1.allocated.has(abyss.startId), "startId always included");
  assert.ok(stage1.allocated.has(firstMulti.id), "early multi-choice node included");
  assert.ok(!stage1.allocated.has(lastMulti.id), "late multi-choice node excluded in Stage 1");
  assert.equal(stage1.allocated.size, 6); // startId + 5 nodes
  assert.deepEqual(stage1.choices, { [firstMulti.id]: 1 });

  // Full 100% application -> includes all nodes and both choices
  const full = applyBuildUpToStep(abyss, sampleBuild, fullOrder.length);
  assert.equal(full.allocated.size, abyss.nodes.length);
  assert.ok(full.allocated.has(lastMulti.id));
  assert.deepEqual(full.choices, {
    [firstMulti.id]: 1,
    [lastMulti.id]: 2
  });
});
