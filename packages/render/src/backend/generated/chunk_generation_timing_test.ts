/**
 * Per-Chunk generation timing (M13 §8.6, PERF-10): a Chunk's time is the sum of its Recipe
 * Entities' last jobs, `warmMaxMs` leaves out cold jobs, `p95Ms` looks at the last 64 jobs, and
 * `RecipeContent` records the jobs of `criticalInput` Entities only (and forgets removed ones).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  createSimulation,
  type CriticalChunk,
  type CriticalDataStore,
  definePlugin,
  defineResource,
  type EntityId,
} from "@toyart/core";
import {
  createProcgenPlugin,
  type GenerationJob,
  type GenerationPool,
  type GenerationRunOptions,
  recipesOf,
} from "@toyart/procgen";
import { installGenerators } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import {
  CHUNK_TIMING_WINDOW,
  ChunkGenerationTiming,
  chunkGenerationTimingOf,
} from "./chunk_generation_timing.ts";
import { RecipeContent } from "./recipe_content.ts";

const A = 1 as unknown as EntityId;
const B = 2 as unknown as EntityId;

Deno.test("a Chunk's time sums its Recipe Entities' last jobs; forget drops one", () => {
  const timing = new ChunkGenerationTiming();
  assertEquals(timing.chunkMs(0, 0), null);
  timing.record(0, 0, A, 4, false);
  timing.record(0, 0, B, 2, true);
  timing.record(0, 0, A, 3, true);
  timing.record(-5, 7, A, 9, true);
  assertEquals(timing.chunkMs(0, 0), 5);
  assertEquals(timing.chunkMs(-5, 7), 9);
  timing.forget(0, 0, B);
  assertEquals(timing.chunkMs(0, 0), 3);
  timing.forget(0, 0, A);
  assertEquals(timing.chunkMs(0, 0), null);
});

Deno.test("totals: warmMaxMs leaves out cold jobs; p95 over the last 64 jobs", () => {
  const timing = new ChunkGenerationTiming();
  assertEquals(timing.totals(), { jobs: 0, lastMs: 0, maxMs: 0, p95Ms: 0, warmMaxMs: 0 });
  timing.record(0, 0, A, 40, false); // the cold first job
  for (let i = 1; i <= 20; i++) timing.record(0, 0, A, i, true);
  assertEquals(timing.totals(), { jobs: 21, lastMs: 20, maxMs: 40, p95Ms: 20, warmMaxMs: 20 });
  for (let i = 0; i < CHUNK_TIMING_WINDOW; i++) timing.record(0, 0, A, i < 60 ? 1 : 7, true);
  const totals = timing.totals();
  assertEquals(totals.p95Ms, 7, "the cold 40 ms job left the window");
  assertEquals(totals.maxMs, 40, "max keeps it");
  assertEquals(totals.warmMaxMs, 20);
});

class TestStore implements CriticalDataStore {
  revision = 0;
  get(chunk: { x: number; z: number }): CriticalChunk | undefined {
    const samples = 65;
    return {
      worldId: "w",
      level: "level.yard",
      chunk,
      revision: 1,
      recipe: "yard.sample",
      outputs: [{
        stepId: "ground",
        generator: "terrain",
        generatorVersion: 1,
        seed: 7,
        output: {
          kind: "terrain",
          data: {
            samples,
            heights: new Float32Array(samples * samples),
            materials: new Uint8Array(samples * samples),
            materialNames: ["grass"],
          },
        },
      }],
    };
  }
  failure() {
    return undefined;
  }
  heightAt() {
    return undefined;
  }
}

Deno.test("RecipeContent times criticalInput Entities per Chunk and forgets removed ones", () => {
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createProcgenPlugin({ generationWorkers: 0 }),
      definePlugin({
        name: "chunkTimingTest",
        doc: "test",
        resources: [defineResource("criticalData", { doc: "test", create: () => new TestStore() })],
      }),
    ],
  });
  installGenerators(sim.world);
  const timers: (((ms: number, warm: boolean) => void) | undefined)[] = [];
  const pool = {
    run(_job: GenerationJob, options?: GenerationRunOptions) {
      timers.push(options?.onTimed);
      return new Promise(() => {});
    },
    cancelGroup() {},
  } as unknown as GenerationPool;
  const content = new RecipeContent({
    world: sim.world,
    sink: { setOwner() {}, removeOwner() {} },
    pool: () => pool,
    recipes: recipesOf(sim.world),
    kitInfo: () => null,
    now: () => 0,
  });
  const chunk = sim.world.spawn({
    transform: {},
    recipe: { recipe: "scatter.meadow" },
    criticalInput: { chunkX: 2, chunkZ: -3, revision: 1 },
  });
  sim.world.spawn({ transform: {}, recipe: { recipe: "scatter.meadow" } });
  content.sync();
  assertEquals(timers.length, 2);
  assertEquals(timers[1], undefined, "an Entity without criticalInput is not a Chunk job");
  timers[0]!(6.5, false);
  const timing = chunkGenerationTimingOf(sim.world);
  assertEquals(timing.chunkMs(2, -3), 6.5);
  assertEquals(timing.totals().jobs, 1);
  sim.world.despawn(chunk);
  content.sync();
  assertEquals(timing.chunkMs(2, -3), null, "a removed Entity no longer counts");
});
