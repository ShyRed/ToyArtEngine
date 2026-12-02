import { assert, assertEquals, assertRejects } from "@std/assert";
import { createAssetsPlugin } from "@toyart/assets";
import { createSimulation } from "@toyart/core";
import { createProcgenPlugin, generationPoolOf, recipesOf } from "./procgen_plugin.ts";
import { TEST_GENERATORS } from "./recipes/test_recipes.ts";

Deno.test("the Plugin provides recipes, a lazy generationPool and the kitGrid and recipe Components", async () => {
  const sim = createSimulation({
    plugins: [createProcgenPlugin({ generators: TEST_GENERATORS, generationWorkers: 0 })],
  });
  const names = sim.registry.components().map((component) => component.name);
  assert(names.includes("kitGrid") && names.includes("recipe"), names.join(", "));
  assertEquals(recipesOf(sim.world).revision, 0);
  const handle = generationPoolOf(sim.world);
  assertEquals(handle.started, false, "no pool before get()");
  const pool = handle.get();
  assert(handle.started);
  assertEquals(handle.get(), pool);
  assertEquals(pool.size, 0);
  const result = await pool.run({ kind: "generator", generator: "testSlow", seed: 2, params: {} });
  assertEquals((result as { output: { seed: number } }).output.seed, 2);
  const pending = pool.run({ kind: "generator", generator: "testSlow", seed: 3, params: {} });
  sim.dispose();
  await assertRejects(
    () => pending,
    DOMException,
    undefined,
    "the pool is disposed with the World",
  );
});

Deno.test("the Plugin registers the recipe document format when the Game has assets", () => {
  const sim = createSimulation({ plugins: [createAssetsPlugin(), createProcgenPlugin()] });
  try {
    assert(sim.world.resource("assets").formats.has("recipe"));
  } finally {
    sim.dispose();
  }
  const bare = createSimulation({ plugins: [createProcgenPlugin()] });
  assertEquals(generationPoolOf(bare.world).started, false);
  bare.dispose();
});
