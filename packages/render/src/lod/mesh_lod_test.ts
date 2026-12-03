/**
 * Imported mesh LOD (REN-19, M13 §10.2): `_LOD1`/`_LOD2` sibling grouping, selection by projected
 * size with 10 % hysteresis, `drawDistanceScale`, and the per-Frame update of model slots.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { applyLodLevel, createLodState, findLodGroups, type LodNode } from "./lod_groups.ts";
import {
  LOD_HYSTERESIS,
  LOD_SCREEN_FRACTIONS,
  projectedScreenFraction,
  selectLodLevel,
} from "./lod_selection.ts";
import { type LodModelSlot, updateModelLods } from "./model_lod.ts";

function node(name: string, children: LodNode[] = []): LodNode {
  return { name, visible: true, children };
}

function visibleNames(root: LodNode): string[] {
  const names: string[] = [];
  const walk = (n: LodNode) => {
    if (n.visible && n !== root) names.push(n.name);
    n.children.forEach(walk);
  };
  walk(root);
  return names;
}

Deno.test("_LOD1/_LOD2 siblings group with their base; orphans stay ordinary nodes", () => {
  const root = node("root", [
    node("chair"),
    node("chair_LOD1"),
    node("chair_LOD2"),
    node("lamp_LOD2"),
    node("lamp"),
    node("ghost_LOD1"),
    node("table", [node("leg"), node("leg_LOD1")]),
  ]);
  const groups = findLodGroups(root);
  assertEquals(
    groups.map((group) => group.levels.map((level) => level?.name ?? null)),
    [["chair", "chair_LOD1", "chair_LOD2"], ["lamp", null, "lamp_LOD2"], ["leg", "leg_LOD1", null]],
  );
  createLodState(root);
  assertEquals(visibleNames(root), ["chair", "lamp", "ghost_LOD1", "table", "leg"]);
  applyLodLevel(groups, 1);
  assertEquals(visibleNames(root), ["chair_LOD1", "lamp", "ghost_LOD1", "table", "leg_LOD1"]);
  applyLodLevel(groups, 2);
  assertEquals(visibleNames(root), ["chair_LOD2", "lamp_LOD2", "ghost_LOD1", "table", "leg_LOD1"]);
});

Deno.test("selection: LOD1 below 0.25, LOD2 below 0.1, with a 10 % hysteresis band", () => {
  const [one, two] = LOD_SCREEN_FRACTIONS;
  const h = LOD_HYSTERESIS;
  assertEquals(selectLodLevel(0, 1), 0);
  assertEquals(selectLodLevel(0, one * (1 - h) + 1e-6), 0, "inside the band: stays");
  assertEquals(selectLodLevel(0, one * (1 - h) - 1e-6), 1);
  assertEquals(selectLodLevel(1, one * (1 + h) - 1e-6), 1, "inside the band: stays");
  assertEquals(selectLodLevel(1, one * (1 + h) + 1e-6), 0);
  assertEquals(selectLodLevel(1, two * (1 - h) - 1e-6), 2);
  assertEquals(selectLodLevel(2, two * 1.05), 2);
  assertEquals(selectLodLevel(2, two * (1 + h) + 1e-6), 1);
  assertEquals(selectLodLevel(0, 0.01), 2, "jumps two levels at once");
  assertEquals(selectLodLevel(2, 5), 0);
  // A fraction wobbling ±5 % around the boundary never flips.
  let level = 0;
  for (let i = 0; i < 20; i++) level = selectLodLevel(level, one * (i % 2 === 0 ? 1.05 : 0.95));
  assertEquals(level, 0);
});

Deno.test("projected fraction: radius · projection[5] / distance; orthographic ignores distance", () => {
  const p5 = 1 / Math.tan(Math.PI / 8); // 45° vertical field of view
  assertEquals(projectedScreenFraction(1, 10, p5), p5 / 10);
  assertEquals(projectedScreenFraction(1, 0.5, p5), Number.POSITIVE_INFINITY);
  assertEquals(projectedScreenFraction(2, 1000, 0.1, true), 0.2);
});

/** A model slot at x along the camera's view, unit bounds (radius √3 / 2). */
function slotAt(x: number, root: LodNode): LodModelSlot & { lodRoot: LodNode } {
  const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
  return {
    lodRoot: root,
    object: { matrixWorld: { elements: matrix } },
    bounds: { min: { x: -0.5, y: -0.5, z: -0.5 }, max: { x: 0.5, y: 0.5, z: 0.5 } },
    instance: { lod: createLodState(root) },
  };
}

Deno.test("updateModelLods switches by distance, scaled by drawDistanceScale", () => {
  const camera = {
    matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
    projectionMatrix: { elements: [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0] },
  };
  const make = () => node("root", [node("rock"), node("rock_LOD1"), node("rock_LOD2")]);
  // radius 0.866, p5 2: fraction = 1.732 / d → LOD1 below d ≈ 7.7, LOD2 below d ≈ 19.2.
  const near = slotAt(3, make());
  const mid = slotAt(12, make());
  const far = slotAt(40, make());
  const plain = { ...slotAt(40, node("root", [node("box")])) };
  assertEquals(updateModelLods([near, mid, far, plain], camera, 1), 2);
  assertEquals(visibleNames(near.lodRoot), ["rock"]);
  assertEquals(visibleNames(mid.lodRoot), ["rock_LOD1"]);
  assertEquals(visibleNames(far.lodRoot), ["rock_LOD2"]);
  assertEquals(updateModelLods([near, mid, far], camera, 1), 0, "steady: no change");
  // Low Quality draws less far: the near model drops to LOD1 at a scale of 0.3.
  assertEquals(updateModelLods([near], camera, 0.3), 1);
  assertEquals(visibleNames(near.lodRoot), ["rock_LOD1"]);
});
