/**
 * Decor Cells (M23 §6.1): large decor placements are binned into 32 m cells keeping rank order,
 * small and non-decor placements stay whole, each cell is one instanced draw whose density still
 * sets `count`, and the CPU cull hides a decor draw by the nearest point of its bounding sphere.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { generatedMesh, roundedBox } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { LAYER_CULL_DISTANCE } from "../../culling/layer_culling.ts";
import { ColorResolver } from "../color_resolver.ts";
import { three } from "../particles/renderable_test_kit.ts";
import {
  DECOR_CELL_INSTANCES,
  DECOR_CELL_M,
  decorCellCulled,
  splitDecorCells,
} from "./decor_cells.ts";
import { GeneratedMeshCache } from "./generated_mesh_cache.ts";
import { recordingGeneratedMaterials } from "./generated_test_kit.ts";
import type { GeneratedPlacement } from "./generated_types.ts";
import { InstancedBatches } from "./instanced_batches.ts";
import { MAX_INSTANCE_SCALE_KEY, upperBound } from "./instance_data.ts";

const mesh = generatedMesh([
  roundedBox({ slot: "cream", family: "felt", size: { x: 1, y: 1, z: 1 } }),
], []);

/**
 * `count` instances along +X from `x0`, `step` metres apart, ascending ranks, scale `scale`;
 * `stride` (coprime with `count`) shuffles which slot of the row an instance takes, so ranks spread
 * over the cells as a scatter's do.
 */
function row(
  count: number,
  step: number,
  fades = true,
  x0 = 0,
  scale = 1,
  stride = 1,
): GeneratedPlacement {
  const transforms = new Float32Array(count * 5);
  const tints = new Float32Array(count * 2);
  const ranks = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    transforms[index * 5] = x0 + ((index * stride) % count) * step;
    transforms[index * 5 + 2] = (index % 2) * 0.5;
    transforms[index * 5 + 4] = scale;
    tints[index * 2] = index;
    ranks[index] = (index + 0.5) / count;
  }
  return { meshKey: "bush", mesh, transforms, tints, ranks, thins: fades, fades };
}

Deno.test("splitDecorCells: only decor placements over 16 instances split, by 32 m origin bins", () => {
  assertEquals(DECOR_CELL_INSTANCES, 16);
  assertEquals(DECOR_CELL_M, 32);
  const small = row(DECOR_CELL_INSTANCES, 4);
  assertEquals(splitDecorCells(small), [small], "16 instances stay whole");
  assertEquals(splitDecorCells(row(DECOR_CELL_INSTANCES + 1, 4)).length, 3, "17 over 64 m split");
  const solid = row(200, 0.5, false);
  assertEquals(splitDecorCells(solid), [solid], "non-decor stays whole");
  const dense = row(200, 0.1); // 20 m: one cell
  assertEquals(splitDecorCells(dense), [dense], "one cell: the placement itself");
  const wide = row(200, 0.5); // 0..99.5 m: cells 0..3
  const cells = splitDecorCells(wide);
  assertEquals(cells.length, 4);
  assertEquals(cells.map((cell) => cell.ranks.length), [64, 64, 64, 8]);
  let seen = 0;
  for (const cell of cells) {
    assertEquals(cell.meshKey, "bush", "cells share the mesh key (one geometry)");
    assertEquals(cell.thins, true);
    for (let index = 0; index < cell.ranks.length; index++) {
      if (index > 0) assert(cell.ranks[index] > cell.ranks[index - 1], "rank order kept");
      const original = Math.round(cell.tints![index * 2]);
      assertEquals(cell.transforms[index * 5], wide.transforms[original * 5], "transform follows");
      assertEquals(cell.ranks[index], wide.ranks[original]);
      seen++;
    }
  }
  assertEquals(seen, 200, "every instance in exactly one cell");
  const negative = splitDecorCells(row(100, 1, true, -50));
  assertEquals(negative.map((cell) => cell.ranks.length), [18, 32, 32, 18], "floor bins");
});

Deno.test("decorCellCulled: nearest point of the sphere placed by the owner's transform", () => {
  const sphere = { x: 10, y: 0, z: 0, radius: 2 };
  const identity = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    scale: { x: 1, y: 1, z: 1 },
  };
  const origin = { x: 0, y: 0, z: 0 };
  assertEquals(decorCellCulled(sphere, identity, origin, 7.9), true, "nearest point at 8 m");
  assertEquals(decorCellCulled(sphere, identity, origin, 8.1), false);
  assertEquals(decorCellCulled(sphere, identity, { x: 10, y: 1, z: 0 }, 0), false, "inside");
  const turned = {
    position: { x: 100, y: 0, z: 0 },
    rotation: { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }, // 90° about +Y: +X → −Z
    scale: { x: 2, y: -2, z: 2 },
  };
  // centre at (100, 0, −20), radius 2 × 2: nearest point 26 m from (100, 0, 10)
  const camera = { x: 100, y: 0, z: 10 };
  assertEquals(decorCellCulled(sphere, turned, camera, 25.9), true);
  assertEquals(decorCellCulled(sphere, turned, camera, 26.1), false);
});

function setup(density = 1) {
  const sim = createSimulation({ plugins: [createStylePlugin({ style: "diorama" })] });
  const style = sim.world.resource("style");
  const framePalette = Float64Array.from(style.paletteVector.values);
  const cache = new GeneratedMeshCache(three, new ColorResolver(), () => ({ style, framePalette }));
  const scene = new three.Scene();
  const batches = new InstancedBatches(
    three,
    sim.world,
    scene,
    recordingGeneratedMaterials(),
    cache,
    density,
  );
  const show = (placement: GeneratedPlacement) => {
    const owner = sim.world.spawn({ transform: {} });
    const entry = cache.acquire(`bush:${owner.id}`, mesh);
    cache.advanceColors(entry, 1e9);
    batches.show(owner, [{ entry, placement }]);
    return owner;
  };
  return { batches, scene, show, world: sim.world };
}

Deno.test("instanced batches: a large decor placement draws one batch per Decor Cell", () => {
  const { batches, show } = setup(0.5);
  const placement = row(200, 0.5, true, 0, 1.5, 73);
  const owner = show(placement);
  const meshes = batches.meshesOf(owner.id);
  assertEquals(meshes.length, 4);
  const cells = splitDecorCells(placement);
  assertEquals(
    meshes.map((drawn) => drawn.count),
    cells.map((cell) => upperBound(cell.ranks, 0.5)),
    "density still sets count, per cell",
  );
  assert(meshes.every((drawn) => drawn.count > 0 && drawn.count < 64), "ranks spread over cells");
  for (const drawn of meshes) assertEquals(drawn.userData[MAX_INSTANCE_SCALE_KEY], 1.5);
  const counts = { batches: 0, instances: 0, visibleInstances: 0 };
  batches.writeCounts(counts);
  assertEquals(counts, { batches: 4, instances: 200, visibleInstances: 100 });
});

Deno.test("cullDecor: hides decor cells beyond the cull distance by their nearest point", () => {
  const { batches, show } = setup();
  const owner = show(row(200, 0.5)); // cells at x 0–32, 32–64, 64–96, 96–100
  const solid = show(row(10, 1, false, 500));
  const cull = LAYER_CULL_DISTANCE.decor;
  batches.sync({ x: 0, y: 0, z: 0 });
  const camera = { x: -20, y: 0, z: 0 }; // cell spheres ~16.5 m: nearest ~20, ~52, ~84, ~115 m
  const culled = batches.cullDecor(camera, cull);
  const visible = batches.meshesOf(owner.id).map((drawn) => drawn.visible);
  assertEquals(visible, [true, true, false, false]);
  assertEquals(culled, 2);
  assertEquals(batches.meshesOf(solid.id)[0].visible, true, "non-decor draws are never culled");
  batches.sync({ x: 0, y: 0, z: 0 });
  assertEquals(batches.cullDecor({ x: 50, y: 0, z: 0 }, cull), 0, "all within range again");
  assertEquals(batches.meshesOf(owner.id).map((drawn) => drawn.visible), [true, true, true, true]);
  batches.sync({ x: 0, y: 0, z: 0 });
  assertEquals(batches.cullDecor({ x: 0, y: 0, z: 400 }, cull), 4);
});

Deno.test("cullDecor: a second cull with no sync between shows again what the first one hid", () => {
  const { batches, show } = setup();
  const owner = show(row(200, 0.5)); // cells at x 0–32, 32–64, 64–96, 96–100
  const cull = LAYER_CULL_DISTANCE.decor;
  batches.sync({ x: 0, y: 0, z: 0 });
  // The editor's capture: a cull from the Camera Rig, then one from the View Override camera.
  assertEquals(batches.cullDecor({ x: 0, y: 0, z: 400 }, cull), 4);
  assertEquals(batches.cullDecor({ x: 50, y: 0, z: 0 }, cull), 0);
  assertEquals(batches.meshesOf(owner.id).map((drawn) => drawn.visible), [true, true, true, true]);
});

Deno.test("cullDecor: a hidden owner's decor stays hidden in range", () => {
  const { batches, show, world } = setup();
  const owner = show(row(200, 0.5));
  world.add(owner, "hidden", {});
  world.flush();
  batches.sync({ x: 0, y: 0, z: 0 });
  batches.cullDecor({ x: 0, y: 0, z: 400 }, LAYER_CULL_DISTANCE.decor);
  batches.cullDecor({ x: 50, y: 0, z: 0 }, LAYER_CULL_DISTANCE.decor);
  assert(batches.meshesOf(owner.id).every((drawn) => !drawn.visible));
});
