/**
 * Recipe content (§11.1, §11.6): one `recipe` job per Entity with group `entity:<id>`, debounced
 * resubmission on change with the group cancelled, auto avoid shapes in the job, despawn cancels
 * and removes; and palette changes recolor cached meshes without regenerating them.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  createSimulation,
  defineComponent,
  definePlugin,
  type EntityId,
  field,
} from "@toyart/core";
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

function fakePool(result?: () => Promise<GenerationResult>) {
  const jobs: { job: GenerationJob; group?: string }[] = [];
  const cancelled: string[] = [];
  const pool = {
    run(job: GenerationJob, options?: { group?: string }): Promise<GenerationResult> {
      jobs.push({ job, group: options?.group });
      // By default never settles: the test inspects submissions only.
      return result?.() ?? new Promise(() => {});
    },
    cancelGroup(group: string) {
      cancelled.push(group);
    },
  } as unknown as GenerationPool;
  return { pool, jobs, cancelled };
}

/** Stand-ins of the physics Components, read by name like render does. */
const physicsStandIns = definePlugin({
  name: "physicsStandIns",
  doc: "test",
  components: [
    defineComponent("collider", { doc: "test", fields: { sensor: field.boolean() } }),
    defineComponent("rigidBody", {
      doc: "test",
      fields: { kind: field.enum(["dynamic", "kinematicPosition", "fixed"]) },
    }),
  ],
});

function setup(result?: () => Promise<GenerationResult>) {
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createProcgenPlugin({ generationWorkers: 0 }),
      physicsStandIns,
    ],
  });
  installGenerators(sim.world); // the shipped Generator Presets
  const { pool, jobs, cancelled } = fakePool(result);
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

Deno.test("recipe content: a moving dynamic body inside the area never regenerates", () => {
  const { sim, content, jobs, clock } = setup();
  sim.world.spawn({ transform: {}, recipe: { recipe: "scatter.meadow", size: { x: 20, y: 20 } } });
  const crate = sim.world.spawn(
    {
      transform: { position: { x: 2, y: 1, z: 0 } },
      collider: {},
      rigidBody: { kind: "dynamic" },
    } as never,
  ) as unknown as { transform: { position: { x: number } } };
  sim.world.spawn(
    {
      transform: { position: { x: -3, y: 1, z: 0 } },
      collider: {},
      rigidBody: { kind: "fixed" },
    } as never,
  );
  content.sync();
  assertEquals(jobs.length, 1);
  const job = jobs[0].job;
  assert(job.kind === "recipe");
  assertEquals(job.input.avoid.length, 1, "only the fixed body avoids");
  for (let frame = 0; frame < 120; frame++) {
    crate.transform.position.x += 0.05;
    clock.time += 16;
    content.sync();
  }
  assertEquals(jobs.length, 1, "no resubmission while the dynamic body moves");
});

Deno.test("recipe content: a failed job keeps the old content and records the error", async () => {
  const { sim, content } = setup(() => Promise.reject(new Error("TAE7904: radius 50 > 10")));
  const entity = sim.world.spawn({ transform: {}, recipe: { recipe: "rock.boulder" } });
  content.sync();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(content.errorOf(entity.id), "Error: TAE7904: radius 50 > 10");
  assertEquals([...content.errors().keys()], [entity.id]);
  assertEquals(content.errorOf(-1 as EntityId), null);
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
