/**
 * Recipe content (§11.1, §11.6): one `recipe` job per Entity with group `entity:<id>`, debounced
 * resubmission on change with the group cancelled, auto avoid shapes in the job, despawn cancels
 * and removes; and palette changes recolor cached meshes without regenerating them.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createSimulation, type EntityId } from "@toyart/core";
import {
  createProcgenPlugin,
  type GenerationJob,
  type GenerationPool,
  type GenerationResult,
  recipesOf,
} from "@toyart/procgen";
import { installGenerators, roundedBox } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { ColorResolver } from "../color_resolver.ts";
import { three } from "../particles/renderable_test_kit.ts";
import { GeneratedMeshCache } from "./generated_mesh_cache.ts";
import type { GeneratedSink } from "./generated_types.ts";
import { groupOf, RecipeContent } from "./recipe_content.ts";

function fakePool() {
  const jobs: { job: GenerationJob; group?: string }[] = [];
  const cancelled: string[] = [];
  const pool = {
    run(job: GenerationJob, options?: { group?: string }): Promise<GenerationResult> {
      jobs.push({ job, group: options?.group });
      return new Promise(() => {}); // never settles: the test inspects submissions only
    },
    cancelGroup(group: string) {
      cancelled.push(group);
    },
  } as unknown as GenerationPool;
  return { pool, jobs, cancelled };
}

function setup() {
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createProcgenPlugin({ generationWorkers: 0 }),
    ],
  });
  installGenerators(sim.world); // the shipped Generator Presets
  const { pool, jobs, cancelled } = fakePool();
  const removed: EntityId[] = [];
  const sink: GeneratedSink = { setOwner() {}, removeOwner: (id) => removed.push(id) };
  const clock = { time: 0 };
  const content = new RecipeContent({
    world: sim.world,
    sink,
    pool: () => pool,
    recipes: recipesOf(sim.world),
    kitInfo: (kit) => kit === "kit.hedge" ? { tiling: "line", piece: "wall" } : null,
    now: () => clock.time,
  });
  return { sim, content, jobs, cancelled, removed, clock };
}

Deno.test("recipe content: submits at once, then debounces a change by 100 ms", () => {
  const { sim, content, jobs, cancelled, clock } = setup();
  const entity = sim.world.spawn({ transform: {}, recipe: { recipe: "rock.boulder", seed: 5 } });
  content.sync();
  assertEquals(jobs.length, 1);
  assertEquals(jobs[0].group, groupOf(entity.id));
  const job = jobs[0].job;
  assertEquals(job.kind === "recipe" && [job.recipe, job.seed], ["rock.boulder", 5]);
  entity.recipe.seed = 6;
  clock.time = 50;
  content.sync();
  assertEquals(jobs.length, 1, "within the debounce");
  clock.time = 160;
  content.sync();
  assertEquals(jobs.length, 2);
  assertEquals(cancelled, [groupOf(entity.id)], "the running job's group is cancelled");
  content.sync();
  assertEquals(jobs.length, 2, "unchanged: nothing new");
});

Deno.test("recipe content: auto avoid shapes reach the job; despawn cancels and removes", () => {
  const { sim, content, jobs, cancelled, removed } = setup();
  sim.world.spawn({
    transform: {},
    kitGrid: {
      kit: "kit.hedge",
      cells: [{ x: 2, y: 0, z: 0, piece: "auto", rotation: 0 }],
    },
  });
  const entity = sim.world.spawn({
    transform: {},
    recipe: { recipe: "scatter.meadow", size: { x: 10, y: 10 } },
  });
  content.sync();
  const job = jobs[0].job;
  assert(job.kind === "recipe");
  assertEquals(job.input.avoid, [{
    kind: "rect",
    min: { x: 1.5, y: -0.5 },
    max: { x: 2.5, y: 0.5 },
  }]);
  assertEquals(job.input.size, { x: 10, y: 10 });
  sim.world.despawn(entity);
  sim.world.flush();
  assertEquals(cancelled, [groupOf(entity.id)]);
  assertEquals(removed, [entity.id]);
  content.dispose();
});

Deno.test("recipe content: an empty recipe never reaches the pool", () => {
  const { sim, content, jobs } = setup();
  sim.world.spawn({ transform: {}, recipe: {} });
  content.sync();
  assertEquals(jobs.length, 0);
});

Deno.test("mesh cache: a palette change recolors in place (no regeneration)", () => {
  const sim = createSimulation({ plugins: [createStylePlugin({ style: "diorama" })] });
  const style = sim.world.resource("style");
  const framePalette = Float64Array.from(style.paletteVector.values);
  const cache = new GeneratedMeshCache(three, new ColorResolver(), () => ({ style, framePalette }));
  const part = roundedBox({ slot: "cream", family: "clay", size: { x: 1, y: 1, z: 1 } });
  const entry = cache.acquire("box", {
    parts: [part],
    sockets: [],
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
  });
  cache.advanceColors(entry, 1e9);
  assert(cache.isColored(entry));
  const before = entry.parts[0].colors[0];
  assertEquals(cache.refreshPalette(), [], "unchanged palette");
  framePalette[style.paletteVector.indexOf("cream") * 3] -= 0.2;
  assertEquals(cache.refreshPalette(), [entry]);
  assertEquals(cache.isColored(entry), false);
  cache.advanceColors(entry, 1e9);
  assert(entry.parts[0].colors[0] < before, "darker cream");
  assertEquals(entry.mesh.parts[0], part, "the same MeshData: nothing regenerated");
});
