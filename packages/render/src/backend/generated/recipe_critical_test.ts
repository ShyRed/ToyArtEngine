/**
 * Recipe content with `criticalInput` (M12 §12.4): no job while the Chunk has no Critical Data,
 * then a job whose `input.critical` holds copies of the Chunk's outputs by step id, transferred to
 * the worker; a new Critical Data revision or a changed `criticalInput.revision` regenerates.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  createSimulation,
  type CriticalChunk,
  type CriticalDataStore,
  defineResource,
  definePlugin,
  type TerrainField,
} from "@toyart/core";
import {
  createProcgenPlugin,
  type GenerationJob,
  type GenerationPool,
  recipesOf,
} from "@toyart/procgen";
import { installGenerators } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { RecipeContent } from "./recipe_content.ts";

/** A minimal `criticalData` Resource the test fills by hand (net's store is not a render import). */
class TestStore implements CriticalDataStore {
  readonly chunks = new Map<string, CriticalChunk>();
  revision = 0;
  get(chunk: { x: number; z: number }) {
    return this.chunks.get(`${chunk.x},${chunk.z}`);
  }
  failure() {
    return undefined;
  }
  heightAt() {
    return undefined;
  }
  put(chunk: CriticalChunk) {
    this.chunks.set(`${chunk.chunk.x},${chunk.chunk.z}`, chunk);
    this.revision++;
  }
}

function terrain(height: number): TerrainField {
  return {
    samples: 2,
    heights: new Float32Array([height, height, height, height]),
    materials: new Uint8Array(4),
    materialNames: ["grass"],
  };
}

function chunkAt(revision: number): CriticalChunk {
  return {
    worldId: "w",
    level: "level.yard",
    chunk: { x: 1, z: -2 },
    revision,
    recipe: "yard.sample",
    outputs: [{
      stepId: "ground",
      generator: "terrain",
      generatorVersion: 1,
      seed: 7,
      output: { kind: "terrain", data: terrain(revision) },
    }],
  };
}

function setup() {
  const store = new TestStore();
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createProcgenPlugin({ generationWorkers: 0 }),
      definePlugin({
        name: "criticalTest",
        doc: "test",
        resources: [defineResource("criticalData", { doc: "test", create: () => store })],
      }),
    ],
  });
  installGenerators(sim.world);
  const jobs: { job: GenerationJob; transfer?: boolean }[] = [];
  const pool = {
    run(job: GenerationJob, options?: { transfer?: boolean }) {
      jobs.push({ job, transfer: options?.transfer });
      return new Promise(() => {});
    },
    cancelGroup() {},
  } as unknown as GenerationPool;
  const clock = { time: 0 };
  const content = new RecipeContent({
    world: sim.world,
    sink: { setOwner() {}, removeOwner() {} },
    pool: () => pool,
    recipes: recipesOf(sim.world),
    kitInfo: () => null,
    now: () => clock.time,
  });
  return { sim, store, content, jobs, clock };
}

Deno.test("criticalInput: no job without data, then the Chunk's outputs as copies", () => {
  const { sim, store, content, jobs } = setup();
  const entity = sim.world.spawn({
    transform: {},
    recipe: { recipe: "scatter.meadow", size: { x: 64, y: 64 } },
    criticalInput: { chunkX: 1, chunkZ: -2, revision: 1 },
  });
  content.sync();
  content.sync();
  assertEquals(jobs.length, 0, "the Chunk has no Critical Data yet");

  store.put(chunkAt(1));
  content.sync();
  assertEquals(jobs.length, 1);
  const job = jobs[0].job;
  assert(job.kind === "recipe");
  assertEquals(jobs[0].transfer, true);
  const ground = job.input.critical?.ground;
  assert(ground?.kind === "terrain");
  assertEquals([...ground.data.heights], [1, 1, 1, 1]);
  const stored = store.get({ x: 1, z: -2 })!.outputs[0].output;
  assert(stored.kind === "terrain" && stored.data.heights !== ground.data.heights, "a copy");
  content.sync();
  assertEquals(jobs.length, 1, "unchanged: nothing new");
  sim.world.despawn(entity);
});

Deno.test("criticalInput: a new data revision or criticalInput.revision regenerates", () => {
  const { sim, store, content, jobs, clock } = setup();
  store.put(chunkAt(1));
  const entity = sim.world.spawn({
    transform: {},
    recipe: { recipe: "scatter.meadow" },
    criticalInput: { chunkX: 1, chunkZ: -2, revision: 1 },
  });
  content.sync();
  assertEquals(jobs.length, 1);

  store.put(chunkAt(2));
  content.sync(); // noticed; waits for the debounce
  clock.time = 200;
  content.sync();
  assertEquals(jobs.length, 2);
  const second = jobs[1].job;
  assert(second.kind === "recipe" && second.input.critical?.ground.kind === "terrain");

  entity.criticalInput!.revision = 2;
  content.sync();
  clock.time = 400;
  content.sync();
  assertEquals(jobs.length, 3);

  const plain = sim.world.spawn({ transform: {}, recipe: { recipe: "rock.boulder" } });
  content.sync();
  const last = jobs[jobs.length - 1];
  assert(last.job.kind === "recipe" && last.job.input.critical === undefined);
  assertEquals(last.transfer, false);
  sim.world.despawn(plain);
});
