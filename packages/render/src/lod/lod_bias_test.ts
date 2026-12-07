/**
 * Mesh LOD bias (AST-18, M18 contract §11, §19.2): `selectLodLevel` adds the Quality Preset's
 * `meshLodBias` and clamps; the hysteresis keeps a biased level steady; `updateModelLods` draws a
 * model one level coarser on `low`, falling back to the finer level a model has; generated meshes'
 * lod gets the same bias (`biasedMeshLod`).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { qualitySettings } from "../quality.ts";
import { createLodState, type LodNode } from "./lod_groups.ts";
import {
  biasedMeshLod,
  LOD_HYSTERESIS,
  LOD_SCREEN_FRACTIONS,
  MAX_LOD_LEVEL,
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

/** A model slot at x along the camera's view, unit bounds. */
function slotAt(x: number, root: LodNode): LodModelSlot & { lodRoot: LodNode } {
  return {
    lodRoot: root,
    object: { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1] } },
    bounds: { min: { x: -0.5, y: -0.5, z: -0.5 }, max: { x: 0.5, y: 0.5, z: 0.5 } },
    instance: { lod: createLodState(root) },
  };
}

const CAMERA = {
  matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
  projectionMatrix: { elements: [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0] },
};

Deno.test("the Quality Presets: low biases one level, medium and high none", () => {
  assertEquals(qualitySettings("low").meshLodBias, 1);
  assertEquals(qualitySettings("medium").meshLodBias, 0);
  assertEquals(qualitySettings("high").meshLodBias, 0);
});

Deno.test("selectLodLevel adds the bias and clamps to the coarsest level", () => {
  const [one, two] = LOD_SCREEN_FRACTIONS;
  assertEquals(selectLodLevel(0, 1, 0), 0);
  assertEquals(selectLodLevel(0, 1, 1), 1, "a near model draws LOD1 on low");
  assertEquals(selectLodLevel(0, (one + two) / 2, 1), 2);
  assertEquals(selectLodLevel(0, 0.01, 1), MAX_LOD_LEVEL, "clamped");
  assertEquals(selectLodLevel(0, 1, 5), MAX_LOD_LEVEL, "a large bias clamps too");
  assertEquals(selectLodLevel(0, 1, -1), 0, "a negative bias is none");
  assertEquals(selectLodLevel(1, 1, 1), 1, "back to the near level (biased)");
});

Deno.test("the hysteresis works on the unbiased level: a wobbling fraction keeps its level", () => {
  const one = LOD_SCREEN_FRACTIONS[0];
  let level = selectLodLevel(0, 1, 1);
  for (let i = 0; i < 20; i++) {
    level = selectLodLevel(level, one * (i % 2 === 0 ? 1 + LOD_HYSTERESIS / 2 : 0.95), 1);
    assertEquals(level, 1);
  }
  assertEquals(selectLodLevel(level, one * (1 - LOD_HYSTERESIS) - 1e-6, 1), 2);
});

Deno.test("updateModelLods with meshLodBias draws a model one level coarser", () => {
  const make = () => node("root", [node("rock"), node("rock_LOD1"), node("rock_LOD2")]);
  const near = slotAt(3, make());
  const mid = slotAt(12, make());
  updateModelLods([near, mid], CAMERA, 1, qualitySettings("low").meshLodBias);
  assertEquals(visibleNames(near.lodRoot), ["rock_LOD1"]);
  assertEquals(visibleNames(mid.lodRoot), ["rock_LOD2"]);
  assertEquals(updateModelLods([near, mid], CAMERA, 1, 1), 0, "steady: no change");
  // A model without LOD2 draws its LOD1 (the levels the model has).
  const two = slotAt(12, node("root", [node("box"), node("box_LOD1")]));
  updateModelLods([two], CAMERA, 1, 1);
  assertEquals(visibleNames(two.lodRoot), ["box_LOD1"]);
  // Back on high: the bias is gone at the next update.
  updateModelLods([near], CAMERA, 1, 0);
  assertEquals(visibleNames(near.lodRoot), ["rock"]);
});

Deno.test("biasedMeshLod: generated meshes' lod plus the bias, clamped to 2", () => {
  assertEquals(biasedMeshLod(0, 0), 0);
  assertEquals(biasedMeshLod(0, 1), 1);
  assertEquals(biasedMeshLod(1, 1), 2);
  assertEquals(biasedMeshLod(2, 1), 2);
  assertEquals(biasedMeshLod(0, Number.NaN), 0);
});
