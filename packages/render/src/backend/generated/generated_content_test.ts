/**
 * Generated content end to end without a GPU (§11.1–§11.7): no pool without `recipe`/`kitGrid`
 * (invariant 7), Kit Grids instanced and shared, step Recipes instanced and their decor thinned by
 * `decorDensity`, single meshes in Static Batches, regeneration on change, removal on despawn.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { generationPoolOf, type RecipeDocument, recipesOf } from "@toyart/procgen";
import { qualitySettings } from "../../quality.ts";
import { generatedBench } from "./generated_test_kit.ts";
import { OWNER_STATE_ATTRIBUTE, OWNER_STATE_PHASE } from "./generated_attributes.ts";
import { hasGenerationSupport } from "./generated_content.ts";

/** Trees and boulders on scatter points (a small step Recipe). */
const GROVE: RecipeDocument = {
  type: "recipe",
  formatVersion: 1,
  name: "grove.render-test",
  doc: "Test: lollipop trees and boulders.",
  tags: ["test"],
  generator: null,
  generatorVersion: null,
  extends: null,
  seed: null,
  params: {},
  steps: [{
    id: "trees",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: { minDistance: 3, margin: 1 },
    input: { points: null, avoid: [] },
    place: [{ recipe: "tree.lollipop", weight: 1, variants: 1, variation: {} }],
  }],
};

/** Daisies on scatter points: decor (the placed Recipe is tagged "decor"). */
const MEADOW: RecipeDocument = {
  ...GROVE,
  name: "meadow.render-test",
  doc: "Test: a meadow of daisies.",
  steps: [{
    ...GROVE.steps[0],
    id: "flowers",
    place: [{ recipe: "flower.daisy", weight: 1, variants: 1, variation: {} }],
  }],
};

function hedgeCells(length: number) {
  return Array.from({ length }, (_, x) => ({ x, y: 0, z: 0, piece: "auto" as const, rotation: 0 }));
}

Deno.test("generated content: a World without recipe or kitGrid Entities starts no pool", async () => {
  const bench = generatedBench();
  assert(hasGenerationSupport(bench.sim.world));
  bench.sim.world.spawn({ transform: {} });
  await bench.settle(5);
  assertEquals(generationPoolOf(bench.sim.world).started, false);
  assertEquals(bench.content.stats().batches, 0);
  assertEquals(bench.cull, [60], "fade at decor cull × drawDistanceScale (high)");
  bench.content.dispose();
});

Deno.test("generated content: a Kit Grid draws every cell; equal pieces share one mesh", async () => {
  const bench = generatedBench("low");
  const world = bench.sim.world;
  const a = world.spawn({ transform: {}, kitGrid: { kit: "kit.hedge", cells: hedgeCells(24) } });
  world.spawn({
    transform: { position: { x: 0, y: 0, z: 10 } },
    kitGrid: { kit: "kit.hedge", cells: hedgeCells(24) },
  });
  await bench.settle();
  assertEquals(generationPoolOf(world).started, true);
  const stats = bench.content.stats();
  assert(stats.batches > 0, "pieces with two or more cells are instanced");
  assertEquals(stats.visibleInstances, stats.instances, "Kit Grids ignore decorDensity");
  const instancedMeshes = bench.content.drawables.instanced.meshesOf(a.id);
  assert(instancedMeshes.length > 0);
  for (const mesh of instancedMeshes) {
    const state = mesh.geometry.getAttribute(OWNER_STATE_ATTRIBUTE).array;
    assertEquals(state[OWNER_STATE_PHASE], -1, "Kit Grid instances never fade");
  }
  const kitMeshes = bench.content.drawables.cache.size;
  assert(kitMeshes <= stats.batches, "both grids share each Kit Piece mesh");
  world.despawn(a);
  world.flush();
  await bench.settle();
  assert(bench.content.stats().batches < stats.batches);
  bench.content.dispose();
  assertEquals(bench.materials.live, 0, "every material released");
});

Deno.test("generated content: a step Recipe's decor is instanced and thinned by decorDensity", async () => {
  const bench = generatedBench("high");
  const world = bench.sim.world;
  recipesOf(world).register(MEADOW, "project");
  const grove = world.spawn({
    transform: {},
    recipe: { recipe: MEADOW.name, seed: 3, size: { x: 40, y: 40 } },
  });
  await bench.settle();
  const high = bench.content.stats();
  assert(high.instances >= 20, `${high.instances} daisies`);
  assertEquals(high.visibleInstances, high.instances);
  const meshes = bench.content.drawables.instanced.meshesOf(grove.id);
  const matrix = meshes[0].instanceMatrix;
  bench.content.applyQuality(qualitySettings("low"));
  const low = bench.content.stats();
  assertEquals(low.instances, high.instances, "no regeneration");
  assert(
    low.visibleInstances < high.instances * 0.4,
    `${low.visibleInstances} of ${high.instances}`,
  );
  assertEquals(meshes[0].instanceMatrix, matrix, "no new buffers");
  assertEquals(
    bench.content.stats().appliedJobs,
    high.appliedJobs,
    "a Quality switch applies nothing",
  );
  bench.content.dispose();
});

Deno.test("generated content: a single-Generator Recipe goes to its Chunk's Static Batch", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const tree = world.spawn({ transform: {}, recipe: { recipe: "tree.round-oak", seed: 1 } });
  await bench.settle();
  const stats = bench.content.stats();
  assertEquals(stats.batches, 0, "one instance: not instanced");
  assert(stats.staticBatches >= 1, "one draw per (Chunk, Material Family)");
  assert(bench.materials.acquired.every((name) => name.endsWith(":static")));
  const applied = stats.appliedJobs;
  world.get(tree.id)!.recipe!.seed = 2; // a change regenerates (debounced)
  await bench.settle();
  assert(bench.content.stats().appliedJobs > applied);
  world.despawn(tree);
  world.flush();
  await bench.settle();
  assertEquals(bench.content.stats().staticBatches, 0, "despawn removes the batch");
  bench.content.dispose();
});

Deno.test("generated content: whenIdle waits for a sync to see a change made just before it", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const grove = world.spawn({ transform: {}, recipe: { recipe: "tree.lollipop", seed: 3 } });
  await bench.settle();
  assert(bench.content.stats().staticBatches + bench.content.stats().batches > 0);
  grove.recipe.recipe = "";
  let idle = false;
  const waiting = bench.content.whenIdle().then(() => idle = true);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assertEquals(idle, false, "no sync has seen the change yet");
  await bench.settle();
  await waiting;
  assertEquals(bench.content.stats().staticBatches + bench.content.stats().batches, 0);
  bench.content.dispose();
});

Deno.test("generated content: a prewarm with generated Entities warms every generated variant", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  let during = -1;
  const none = await bench.content.prewarm(() => {
    during = bench.scene.children.length;
    return Promise.resolve();
  });
  assertEquals([none, during], [0, 0], "no recipe or kitGrid Entity: no warm-up draws");
  world.spawn({ transform: {}, kitGrid: { kit: "kit.hedge", cells: hedgeCells(2) } });
  const draws = await bench.content.prewarm(() => {
    during = bench.scene.children.length;
    return Promise.resolve();
  });
  assert(draws > 0 && draws % 2 === 0, `${draws} warm-up draws (static and instanced per family)`);
  assertEquals(during, draws);
  assertEquals(bench.scene.children.length, 0, "removed after the prewarm");
  assert(
    bench.materials.acquired.includes("felt:instanced") &&
      bench.materials.acquired.includes("felt:static"),
  );
  bench.content.dispose();
  assertEquals(bench.materials.live, 0, "every material released");
});
