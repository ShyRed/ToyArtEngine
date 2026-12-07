/**
 * Chunk LOD draw (M13 §10.2, WLD-10, §8.3): a Recipe Entity with `criticalInput.lod` 1 runs with
 * mesh lod 1 and keeps half its decor; `criticalInput.detail: "low"` runs with lod 2 and
 * `detail: "low"` from the Chunk's `chunkSummaries` entry (under the Recipe's terrain step id), or
 * from its full Critical Data without one; a changed lod, detail or summary regenerates.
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
  type EntityId,
  type TerrainField,
} from "@toyart/core";
import {
  createProcgenPlugin,
  type GenerationJob,
  type GenerationPool,
  type RecipeOutput,
  recipesOf,
} from "@toyart/procgen";
import { installGenerators } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import type { ChunkSummaryEntry, ChunkSummaryView } from "./critical_job_input.ts";
import type { GeneratedPlacement } from "./generated_types.ts";
import { RecipeContent } from "./recipe_content.ts";
import { CHUNK_LOD_DECOR_SCALE } from "./chunk_lod.ts";
import { lowDetailTerrainStep, placementsOf } from "./recipe_placements.ts";

const OWNER = 3 as unknown as EntityId;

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
}

class TestSummaries implements ChunkSummaryView {
  readonly entries = new Map<string, ChunkSummaryEntry>();
  get(key: { readonly x: number; readonly z: number }) {
    return this.entries.get(`${key.x},${key.z}`) ?? null;
  }
}

function terrain(samples: number): TerrainField {
  return {
    samples,
    heights: new Float32Array(samples * samples),
    materials: new Uint8Array(samples * samples),
    materialNames: ["grass"],
  };
}

const CHUNK: CriticalChunk = {
  worldId: "w",
  level: "level.yard",
  chunk: { x: 1, z: -2 },
  revision: 1,
  recipe: "yard.sample",
  outputs: [{
    stepId: "ground",
    generator: "terrain",
    generatorVersion: 1,
    seed: 7,
    output: { kind: "terrain", data: terrain(65) },
  }],
};

function setup(meshLodBias = 0) {
  const store = new TestStore();
  store.chunks.set("1,-2", CHUNK);
  const summaries = new TestSummaries();
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createProcgenPlugin({ generationWorkers: 0 }),
      definePlugin({
        name: "chunkLodTest",
        doc: "test",
        resources: [
          defineResource("criticalData", { doc: "test", create: () => store }),
          defineResource("chunkSummaries" as never, { doc: "test", create: () => summaries }),
        ],
      }),
    ],
  });
  installGenerators(sim.world);
  const jobs: GenerationJob[] = [];
  const pool = {
    run(job: GenerationJob) {
      jobs.push(job);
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
    meshLodBias: () => meshLodBias,
  });
  return { sim, summaries, content, jobs, clock };
}

function lastRecipeJob(jobs: GenerationJob[]) {
  const job = jobs.at(-1);
  assert(job?.kind === "recipe");
  return job;
}

Deno.test("Chunk LOD: lod 1 runs the Recipe with mesh lod 1; a lod change regenerates", () => {
  const { sim, content, jobs, clock } = setup();
  const entity = sim.world.spawn({
    transform: {},
    recipe: { recipe: "scatter.meadow" },
    criticalInput: { chunkX: 1, chunkZ: -2, revision: 1 },
  });
  content.sync();
  assertEquals(lastRecipeJob(jobs).input.lod, undefined, "lod 0 is the M12 job");
  entity.criticalInput!.lod = 1;
  content.sync();
  clock.time = 500;
  content.sync();
  assertEquals(jobs.length, 2);
  assertEquals(lastRecipeJob(jobs).input.lod, 1);
  assertEquals(lastRecipeJob(jobs).input.detail, undefined);
  assert(lastRecipeJob(jobs).input.critical?.ground !== undefined, "full Critical Data");
});

Deno.test("meshLodBias (M18 §11): low runs every Recipe one mesh lod coarser, clamped to 2", () => {
  const { sim, content, jobs } = setup(1);
  sim.world.spawn({ transform: {}, recipe: { recipe: "scatter.meadow" } });
  sim.world.spawn({
    transform: {},
    recipe: { recipe: "scatter.meadow" },
    criticalInput: { chunkX: 1, chunkZ: -2, revision: 1, lod: 1 },
  });
  sim.world.flush();
  content.sync();
  const lods = jobs.map((job) => job.kind === "recipe" ? job.input.lod : "other").sort();
  assertEquals(lods, [1, 2]);
});

Deno.test("low detail: lod 2 from the Chunk Summary, else from full data; a new summary regenerates", () => {
  const { sim, summaries, content, jobs, clock } = setup();
  sim.world.spawn({
    transform: {},
    recipe: { recipe: "scatter.meadow" },
    criticalInput: { chunkX: 1, chunkZ: -2, revision: 1, detail: "low" },
  });
  content.sync();
  const fromFull = lastRecipeJob(jobs);
  assertEquals(fromFull.input.lod, 2);
  assertEquals(fromFull.input.detail, "low");
  const full = fromFull.input.critical?.ground;
  assert(full?.kind === "terrain" && full.data.samples === 65, "no summary yet: the full terrain");

  summaries.entries.set("1,-2", { revision: 1, editSeq: 4, terrain: terrain(17) });
  content.sync();
  clock.time = 500;
  content.sync();
  assertEquals(jobs.length, 2);
  const step = lowDetailTerrainStep(recipesOf(sim.world).get("scatter.meadow"));
  const fromSummary = lastRecipeJob(jobs).input.critical?.[step];
  assert(fromSummary?.kind === "terrain" && fromSummary.data.samples === 17);
  assert(
    fromSummary.data.heights !== summaries.entries.get("1,-2")!.terrain.heights,
    "a copy (transferred)",
  );

  summaries.entries.set("1,-2", { revision: 1, editSeq: 5, terrain: terrain(17) });
  content.sync();
  clock.time = 1000;
  content.sync();
  assertEquals(jobs.length, 3, "a summary with a new edit seq regenerates");
});

Deno.test("Chunk LOD halves decor: ranks below the scale are kept and stretched", () => {
  const output: RecipeOutput = {
    meshes: [
      { key: "grass#1", mesh: { parts: [], bounds: { min: {}, max: {} } } as never },
      { key: "house#1", mesh: { parts: [], bounds: { min: {}, max: {} } } as never },
    ],
    batches: [
      {
        meshKey: "grass#1",
        transforms: Float32Array.from({ length: 20 }, (_, i) => i),
        tints: Float32Array.from({ length: 8 }, (_, i) => i),
        ranks: Float32Array.from([0.1, 0.4, 0.6, 0.9]),
        radius: 1,
      },
      {
        meshKey: "house#1",
        transforms: new Float32Array(5),
        tints: new Float32Array(2),
        ranks: Float32Array.from([0.9]),
        radius: 1,
      },
    ] as never,
    data: {},
  };
  const isDecor = (key: string) => key.startsWith("grass");
  const placements: GeneratedPlacement[] = placementsOf(
    OWNER,
    1,
    output,
    isDecor,
    CHUNK_LOD_DECOR_SCALE,
  );
  const grass = placements.find((p) => p.meshKey.endsWith("grass#1"))!;
  assertEquals([...grass.ranks].map((r) => Math.round(r * 100) / 100), [0.2, 0.8]);
  assertEquals([...grass.transforms], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals([...grass.tints!], [0, 1, 2, 3]);
  const house = placements.find((p) => p.meshKey.endsWith("house#1"))!;
  assertEquals(house.ranks.length, 1, "non-decor keeps every instance");
  assertEquals(
    placementsOf(OWNER, 1, output, isDecor).find((p) => p.meshKey.endsWith("grass#1"))!
      .ranks.length,
    4,
    "scale 1 keeps all",
  );
});
