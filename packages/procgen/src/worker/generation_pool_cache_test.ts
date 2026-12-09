/**
 * Generation Pool results in the Generation Cache (M21 contract §11.3, namespace `job`): a run
 * with `cache: true` stores its result and a later identical run is answered without a job; Game
 * Generators and a disabled cache never use it; a cancelled lookup rejects and leaves the pool
 * idle.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import {
  createMemoryGenerationCache,
  createMemoryGenerationCacheStore,
} from "../cache/memory_cache.ts";
import { createSessionGenerationCache } from "../cache/session_cache.ts";
import { TEST_GENERATORS } from "../recipes/test_recipes.ts";
import { SHIPPED_GENERATORS } from "../shipped_generators.ts";
import type { GenerationJob } from "./generation_job.ts";
import { createGenerationPool } from "./generation_pool.ts";

const generators = createGeneratorRegistry([...SHIPPED_GENERATORS, ...TEST_GENERATORS]);

function cachedPool() {
  const store = createMemoryGenerationCacheStore();
  const cache = createSessionGenerationCache((options) =>
    createMemoryGenerationCache(options, store)
  );
  const pool = createGenerationPool({ size: 0, generators, cache });
  return { pool, cache, store };
}

const scatterJob: GenerationJob = {
  kind: "generator",
  generator: "scatterPoints",
  seed: 7,
  params: { width: 8, depth: 8, density: 0.5 },
};

const mergeJob = (): GenerationJob => ({
  kind: "merge",
  items: [{
    mesh: {
      parts: [{
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        uvs: new Float32Array(6),
        slotIndices: new Uint8Array(3),
        shade: new Float32Array([1, 1, 1]),
        sway: new Float32Array(3),
        indices: new Uint32Array([0, 1, 2]),
        slots: ["body"],
        family: "felt",
        detail: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
        bake: null,
      }],
      sockets: [],
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 0 } },
    },
    matrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 3, 1]),
  }],
});

Deno.test("generation pool cache: a stored result answers the same job without running it", async () => {
  const { pool, cache, store } = cachedPool();
  for (const job of [scatterJob, mergeJob()]) {
    const jobsBefore = pool.jobMs.jobs;
    const first = await pool.run(job, { cache: true });
    assertEquals(pool.jobMs.jobs, jobsBefore + 1, "the first run computes");
    await pool.whenIdle();
    // The store is written in the background; wait until it holds the entry.
    for (let tries = 0; tries < 50 && store.keys("job").length === 0; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    let timed = false;
    const second = await pool.run(job, { cache: true, onTimed: () => timed = true });
    assertEquals(pool.jobMs.jobs, jobsBefore + 1, "the second run is answered from the cache");
    assertEquals(timed, false, "a cached answer is not timed");
    assertEquals(second, first);
  }
  assertEquals(store.keys("job").length, 2);
  assertEquals(cache.stats.hits, 2);
  pool.dispose();
});

Deno.test("generation pool cache: Game Generators, runs without cache and a disabled cache skip it", async () => {
  const { pool, cache, store } = cachedPool();
  const gameJob: GenerationJob = {
    kind: "generator",
    generator: "testBlock",
    seed: 3,
    params: {},
  };
  await pool.run(gameJob, { cache: true }); // its code is in no key: never cached
  await pool.run(scatterJob); // no `cache: true`
  cache.enabled = false;
  await pool.run(scatterJob, { cache: true });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assertEquals(store.keys("job"), []);
  assertEquals([cache.stats.hits, cache.stats.misses], [0, 0], "no lookup reached the cache");
  assertEquals(pool.jobMs.jobs, 3);
  pool.dispose();
});

Deno.test("generation pool cache: a lookup counts as pending and a cancelled one rejects", async () => {
  const { pool } = cachedPool();
  const controller = new AbortController();
  const running = pool.run(scatterJob, { cache: true, signal: controller.signal });
  assertEquals(pool.pending, 1, "the lookup is pending");
  controller.abort();
  const error = await assertRejects(() => running);
  assert(error instanceof DOMException && error.name === "AbortError");
  assertEquals(pool.pending, 0);
  await pool.whenIdle();
  assertEquals(pool.jobMs.jobs, 0, "the cancelled job never ran");
  pool.dispose();
});
