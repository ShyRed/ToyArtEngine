/**
 * `game.generation` (M11 contract §12.1, §12.3) in a headless Game: the Recipe library is the
 * `recipes` Resource; `run()` returns a Recipe's output through the inline pool (headless Games
 * default to `generationWorkers: 0`); `stats()` and `whenIdle()` never start the pool; unknown
 * Recipes reject with TAE7905; aborting rejects with an AbortError; `__toyart.generation` mirrors
 * it and `renderInfo().generated` is all 0 without render's generated content.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { generationPoolOf, recipesOf, sessionGenerationCacheOf } from "@toyart/procgen";
import { hashGeneratedMesh, runRecipe } from "@toyart/procgen/generators";
import { createCountedQueue, createGame, type HeadlessGame, isToyArtError } from "../../mod.ts";
import { GENERATION_QUEUES } from "./generation_facade.ts";
import { resolveProcgenOptions } from "../resolve_options.ts";
import { ENGINE_VERSION } from "../engine_version.g.ts";
import { toyFigureModelsOf } from "../figures/toy_figure_models.ts";

async function startedGame(): Promise<HeadlessGame> {
  const game = createGame({ headless: true });
  await game.start();
  await game.loadAutomation();
  return game;
}

Deno.test("game.generation.recipes is the recipes Resource with the shipped Generator Presets", async () => {
  const game = await startedGame();
  try {
    assertEquals(game.generation.recipes, recipesOf(game.world));
    assert(game.generation.recipes.has("tree.round-oak"));
  } finally {
    game.stop();
  }
});

Deno.test("stats() and whenIdle() do not start the Generation Pool", async () => {
  const game = await startedGame();
  try {
    await game.generation.whenIdle();
    assertEquals(game.generation.stats(), {
      poolSize: 0,
      pending: 0,
      applied: 0,
      batches: 0,
      instances: 0,
      jobMs: { last: 0, max: 0, jobs: 0 },
    });
    assertEquals(generationPoolOf(game.world).started, false);
  } finally {
    game.stop();
  }
});

Deno.test("whenIdle() waits for the Toy Figures being generated (M21 §9.1)", async () => {
  const game = await startedGame();
  try {
    const figures = toyFigureModelsOf(game.world);
    figures.started();
    let idle = false;
    const waiting = game.generation.whenIdle().then(() => idle = true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assertEquals(idle, false, "a figure is still being generated");
    figures.finished();
    await waiting;
    assertEquals(idle, true);
  } finally {
    game.stop();
  }
});

Deno.test("whenIdle() settles the registered generation queues only (M24 §3.3)", async () => {
  const game = await startedGame();
  try {
    const bakes = createCountedQueue("texture-bakes");
    const other = createCountedQueue("asset-loads-elsewhere");
    game.work.register(bakes);
    game.work.register(other);
    other.started(); // not a generation queue: never waited for
    bakes.started();
    let idle = false;
    const waiting = game.generation.whenIdle().then(() => idle = true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    assertEquals(idle, false, "a Texture Bake is pending");
    bakes.finished();
    await waiting;
    assertEquals(idle, true);
    assertEquals(GENERATION_QUEUES, [
      "generation-pool",
      "generated-content",
      "toy-figures",
      "texture-bakes",
      "impostor-bakes",
    ]);
  } finally {
    game.stop();
  }
});

Deno.test("run() returns the same output as runRecipe, inline in a headless Game", async () => {
  const game = await startedGame();
  try {
    const output = await game.generation.run("rock.boulder", { seed: 7 });
    const expected = runRecipe(
      { library: game.generation.recipes, generators: game.generators },
      "rock.boulder",
      { seed: 7 },
    );
    assertEquals(output.meshes.map((m) => m.key), expected.meshes.map((m) => m.key));
    assertEquals(
      hashGeneratedMesh(output.meshes[0].mesh),
      hashGeneratedMesh(expected.meshes[0].mesh),
    );
    assertEquals(output.batches.length, 1);
    const pool = generationPoolOf(game.world);
    assert(pool.started);
    assertEquals(pool.get().size, 0, "headless Games run generation inline");
    await game.generation.whenIdle();
    assertEquals(game.generation.stats().pending, 0);
    assertEquals(game.generation.stats().jobMs.jobs, 1, "M13: the inline job is timed");
  } finally {
    game.stop();
  }
});

Deno.test("run() of an unknown Recipe rejects with TAE7905; an aborted run with AbortError", async () => {
  const game = await startedGame();
  try {
    const error = await assertRejects(() => game.generation.run("tree.nope"));
    assert(isToyArtError(error) && error.code === "TAE7905");
    const controller = new AbortController();
    const running = game.generation.run("tree.round-oak", { signal: controller.signal });
    controller.abort();
    const aborted = await assertRejects(() => running);
    assertEquals((aborted as DOMException).name, "AbortError");
  } finally {
    game.stop();
  }
});

Deno.test("__toyart.generation and renderInfo().generated report the counters", async () => {
  const game = await startedGame();
  try {
    await game.automation!.generation.whenIdle();
    assertEquals(game.automation!.generation.stats(), game.generation.stats());
    assertEquals(game.automation!.renderInfo().generated, {
      batches: 0,
      instances: 0,
      visibleInstances: 0,
      staticBatches: 0,
      pendingJobs: 0,
      appliedJobs: 0,
    });
  } finally {
    game.stop();
  }
});

Deno.test("procgen options: headless defaults to inline generation, options win", () => {
  const worker = () => ({}) as Worker;
  assertEquals(resolveProcgenOptions({}, "none"), { generationWorkers: 0 });
  const eightCores = { hardwareConcurrency: 8, deviceMemoryGb: 8 };
  assertEquals(resolveProcgenOptions({}, "browser", eightCores), { generationWorkers: 4 });
  assertEquals(
    resolveProcgenOptions({ generationWorkers: 2, generationWorker: worker }, "none"),
    { generationWorkers: 2, generationWorker: worker },
  );
  assertEquals(resolveProcgenOptions({ generationWorkers: 3 }, "browser", eightCores), {
    generationWorkers: 3,
  });
  assertEquals(resolveProcgenOptions({ generators: [] }, "browser", eightCores), {
    generators: [],
    generationWorkers: 4,
  });
});

Deno.test("procgen options: a browser Game sizes its pool from the Capability Report (M23 §9.2)", () => {
  const options = (hardwareConcurrency: number, deviceMemoryGb: number | null) =>
    resolveProcgenOptions({}, "browser", { hardwareConcurrency, deviceMemoryGb });
  assertEquals(options(4, null), { generationWorkers: 3 });
  assertEquals(options(8, 4), { generationWorkers: 2 });
  assertEquals(options(8, 2), { generationWorkers: 1 });
  assertEquals(options(0, null), { generationWorkers: 1 }, "a missing core count counts as 2");
  // Without a seam it reads the page's report (here Deno's navigator): always 1..4 workers.
  const fromPage = resolveProcgenOptions({}, "browser").generationWorkers;
  assertEquals(typeof fromPage === "number" && fromPage >= 1 && fromPage <= 4, true);
});

Deno.test("game.generation.cache switches the session Generation Cache, keyed by ENGINE_VERSION", async () => {
  const game = await startedGame();
  try {
    const session = sessionGenerationCacheOf(game.world);
    assertEquals(game.generation.cache, true);
    assertEquals(session.engineVersion, ENGINE_VERSION, "keys carry the engine's major.minor");
    game.generation.cache = false;
    assertEquals(session.enabled, false);
    assertEquals(await session.get("bake", "any"), null);
    assertEquals([session.stats.hits, session.stats.misses], [0, 0], "no lookup while off");
    game.generation.cache = true;
    assertEquals(session.enabled, true);
  } finally {
    game.stop();
  }
});
