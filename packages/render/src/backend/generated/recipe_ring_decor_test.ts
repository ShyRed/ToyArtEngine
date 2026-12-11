/**
 * Open World ring decor (M23 §6.2): a full-detail Chunk Entity whose Recipe places decor runs with
 * `input.decor: false` while its Chunk lies beyond the decor cull distance, regenerates with decor
 * once it comes within range, and drops it again only past the hysteresis; Recipes without decor,
 * low-detail Chunks and a missing camera are never affected.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  createSimulation,
  type CriticalChunk,
  type CriticalDataStore,
  definePlugin,
  defineResource,
  type Vec3,
} from "@toyart/core";
import {
  createProcgenPlugin,
  type GenerationJob,
  type GenerationPool,
  type RecipeDocument,
  recipesOf,
} from "@toyart/procgen";
import { installGenerators } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { LAYER_CULL_DISTANCE } from "../../culling/layer_culling.ts";
import { RecipeContent } from "./recipe_content.ts";
import { chunkKeepsDecor, hasDecorSteps, RING_DECOR_HYSTERESIS_M } from "./ring_decor.ts";
import { REGENERATE_DEBOUNCE_MS } from "./static_batch_plan.ts";

/** Chunk ground, then grass tufts (decor) on it. */
const CHUNK_RECIPE: RecipeDocument = {
  type: "recipe",
  formatVersion: 1,
  name: "chunk.ring-decor-test",
  doc: "Test: a Chunk Recipe with decor.",
  tags: ["test"],
  generator: null,
  generatorVersion: null,
  extends: null,
  seed: null,
  params: {},
  steps: [{
    id: "meadow",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: { minDistance: 2, margin: 0.5 },
    input: { points: null, avoid: [] },
    place: [{ recipe: "grass.tuft", weight: 1, variants: 1, variation: {} }],
  }],
};

/** The same Chunk with trees only (no decor). */
const GROVE_RECIPE: RecipeDocument = {
  ...CHUNK_RECIPE,
  name: "grove.ring-decor-test",
  steps: [{
    ...CHUNK_RECIPE.steps[0],
    place: [{ recipe: "tree.lollipop", weight: 1, variants: 1, variation: {} }],
  }],
};

const CHUNK: CriticalChunk = {
  worldId: "w",
  level: "level.open",
  chunk: { x: 0, z: 0 },
  revision: 1,
  recipe: CHUNK_RECIPE.name,
  outputs: [],
};

function setup(cameraAt: Vec3 | null) {
  const store: CriticalDataStore = {
    revision: 0,
    get: (chunk) => chunk.x === 0 && chunk.z === 0 ? CHUNK : undefined,
    failure: () => undefined,
    heightAt: () => undefined,
  } as CriticalDataStore;
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createProcgenPlugin({ generationWorkers: 0 }),
      definePlugin({
        name: "ringDecorTest",
        doc: "test",
        resources: [defineResource("criticalData", { doc: "test", create: () => store })],
      }),
    ],
  });
  installGenerators(sim.world);
  const recipes = recipesOf(sim.world);
  recipes.register(CHUNK_RECIPE, "project");
  recipes.register(GROVE_RECIPE, "project");
  const jobs: GenerationJob[] = [];
  const pool = {
    run(job: GenerationJob) {
      jobs.push(job);
      return new Promise(() => {});
    },
    cancelGroup() {},
  } as unknown as GenerationPool;
  const clock = { time: 0 };
  const camera = { position: cameraAt };
  const content = new RecipeContent({
    world: sim.world,
    sink: { setOwner() {}, removeOwner() {} },
    pool: () => pool,
    recipes,
    kitInfo: () => null,
    now: () => clock.time,
    ringDecor: {
      camera: () => camera.position,
      cullDistance: () => LAYER_CULL_DISTANCE.decor,
    },
  });
  /** Syncs once, then again after the debounce. */
  const settle = () => {
    content.sync();
    clock.time += REGENERATE_DEBOUNCE_MS + 1;
    content.sync();
  };
  return { sim, content, jobs, camera, settle };
}

function decorOf(job: GenerationJob | undefined): boolean | undefined {
  assert(job?.kind === "recipe");
  return job.input.decor;
}

Deno.test("chunkKeepsDecor: the Chunk square's nearest point, hysteresis of one Decor Cell", () => {
  assertEquals(RING_DECOR_HYSTERESIS_M, 32);
  const keeps = (had: boolean, x: number, z: number) =>
    chunkKeepsDecor(had, 0, 0, { x, y: 999, z }, 60);
  assertEquals(keeps(false, 30, 10), true, "inside, height ignored");
  assertEquals(keeps(false, -60, 20), true, "60 m west");
  assertEquals(keeps(false, -61, 20), false);
  assertEquals(keeps(false, 64 + 42, 64 + 42), true, "59.4 m diagonally");
  assertEquals(keeps(false, 64 + 43, 64 + 43), false, "60.8 m diagonally");
  assertEquals(keeps(true, -61, 20), true, "a Chunk with decor keeps it past the edge");
  assertEquals(keeps(true, -92, 20), true);
  assertEquals(keeps(true, -93, 20), false);
  assertEquals(chunkKeepsDecor(false, 2, -1, { x: 128 - 60, y: 0, z: -32 }, 60), true);
});

Deno.test("ring decor: a far Chunk runs without decor and regenerates with it once within range", () => {
  const { sim, jobs, camera, settle } = setup({ x: -200, y: 0, z: 32 });
  sim.world.spawn({
    transform: { position: { x: 32, y: 0, z: 32 } },
    recipe: { recipe: CHUNK_RECIPE.name, size: { x: 64, y: 64 } },
    criticalInput: { chunkX: 0, chunkZ: 0, revision: 1 },
  });
  sim.world.flush();
  settle();
  assertEquals(jobs.length, 1);
  assertEquals(decorOf(jobs[0]), false, "200 m away: no decor steps");

  camera.position = { x: -50, y: 0, z: 32 }; // 50 m: within the 60 m decor distance
  settle();
  assertEquals(jobs.length, 2);
  assertEquals(decorOf(jobs[1]), undefined, "within range: decor again");

  camera.position = { x: -80, y: 0, z: 32 }; // 80 m: inside the hysteresis
  settle();
  assertEquals(jobs.length, 2, "no regeneration inside the hysteresis");

  camera.position = { x: -100, y: 0, z: 32 }; // 100 m: past 60 + 32
  settle();
  assertEquals(jobs.length, 3);
  assertEquals(decorOf(jobs[2]), false);
});

Deno.test("ring decor: no-decor Recipes, low-detail Chunks and no camera keep the plain job", () => {
  const far = setup({ x: -500, y: 0, z: 0 });
  far.sim.world.spawn({
    transform: {},
    recipe: { recipe: GROVE_RECIPE.name },
    criticalInput: { chunkX: 0, chunkZ: 0, revision: 1 },
  });
  far.sim.world.spawn({
    transform: {},
    recipe: { recipe: CHUNK_RECIPE.name },
    criticalInput: { chunkX: 0, chunkZ: 0, revision: 1, detail: "low" },
  });
  far.sim.world.flush();
  far.settle();
  assertEquals(far.jobs.length, 2);
  assertEquals(far.jobs.map(decorOf), [undefined, undefined]);
  assert(!hasDecorSteps(recipesOf(far.sim.world), GROVE_RECIPE.name));
  assert(hasDecorSteps(recipesOf(far.sim.world), CHUNK_RECIPE.name));

  const headless = setup(null);
  headless.sim.world.spawn({
    transform: {},
    recipe: { recipe: CHUNK_RECIPE.name },
    criticalInput: { chunkX: 0, chunkZ: 0, revision: 1 },
  });
  headless.sim.world.flush();
  headless.settle();
  assertEquals(headless.jobs.map(decorOf), [undefined], "no camera: decor");
});
