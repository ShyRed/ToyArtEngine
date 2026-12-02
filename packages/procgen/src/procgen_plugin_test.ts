import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { createAssetsPlugin } from "@toyart/assets";
import { createSimulation, isToyArtError } from "@toyart/core";
import { generatorsLoaded, loadGenerators, SHIPPED_GENERATOR_NAMES } from "./generators_loading.ts";
import { installGenerators } from "./install_generators.ts";
import { createProcgenPlugin, generationPoolOf, recipesOf } from "./procgen_plugin.ts";
import { SHIPPED_RECIPES } from "./recipes/shipped_presets.ts";
import { TEST_GENERATORS } from "./recipes/test_recipes.ts";
import { SHIPPED_GENERATORS } from "./shipped_generators.ts";

Deno.test("the Plugin provides recipes, a lazy generationPool and the kitGrid and recipe Components", async () => {
  const sim = createSimulation({
    plugins: [createProcgenPlugin({ generators: TEST_GENERATORS, generationWorkers: 0 })],
  });
  const names = sim.registry.components().map((component) => component.name);
  assert(names.includes("kitGrid") && names.includes("recipe"), names.join(", "));
  assert(names.includes("criticalInput"), names.join(", "));
  await loadGenerators(sim.world);
  assertEquals(recipesOf(sim.world).list().length, SHIPPED_RECIPES.length);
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

Deno.test("the generation code arrives with loadGenerators: Generators, Presets, the recipe format", async () => {
  const sim = createSimulation({ plugins: [createAssetsPlugin(), createProcgenPlugin()] });
  try {
    assertEquals(generatorsLoaded(sim.world), false);
    assertEquals(sim.world.resource("generators").list(), []);
    assertEquals(recipesOf(sim.world).list(), []);
    assert(!sim.world.resource("assets").formats.has("recipe"));
    const error = assertThrows(() => generationPoolOf(sim.world).get());
    assert(isToyArtError(error, "TAE7915"), String(error));
    const load = loadGenerators(sim.world);
    assertEquals(loadGenerators(sim.world), load, "one load per World");
    await load;
    assert(generatorsLoaded(sim.world));
    assertEquals(
      sim.world.resource("generators").list().map((generator) => generator.name),
      SHIPPED_GENERATOR_NAMES,
    );
    assertEquals(
      recipesOf(sim.world).list().map((recipe) => recipe.name),
      SHIPPED_RECIPES.map((recipe) => recipe.name),
    );
    assert(recipesOf(sim.world).list().every((recipe) => recipe.origin === "engine"));
    assert(sim.world.resource("assets").formats.has("recipe"));
  } finally {
    sim.dispose();
  }
});

Deno.test("Simulation.load() runs loadGenerators; installGenerators does the same synchronously", async () => {
  const loaded = createSimulation({ plugins: [createProcgenPlugin()] });
  await loaded.load();
  assert(generatorsLoaded(loaded.world));
  loaded.dispose();
  const installed = createSimulation({ plugins: [createProcgenPlugin()] });
  installGenerators(installed.world);
  assert(generatorsLoaded(installed.world));
  installGenerators(installed.world); // a second call does nothing
  await loadGenerators(installed.world); // and resolves at once
  assertEquals(installed.world.resource("generators").list().length, SHIPPED_GENERATORS.length);
  installed.dispose();
});

Deno.test("SHIPPED_GENERATOR_NAMES names every shipped Generator", () => {
  assertEquals(
    SHIPPED_GENERATOR_NAMES,
    SHIPPED_GENERATORS.map((generator) => generator.name).sort(),
  );
});

Deno.test("a bare World with the Plugin starts no pool", () => {
  const bare = createSimulation({ plugins: [createProcgenPlugin()] });
  assertEquals(generationPoolOf(bare.world).started, false);
  bare.dispose();
});

Deno.test("TAE7916: createProcgenPlugin checks generationWorkers at startup", () => {
  for (const generationWorkers of [-1, 1.5, Number.NaN, 5]) {
    const error = assertThrows(() => createProcgenPlugin({ generationWorkers }));
    assert(isToyArtError(error, "TAE7916"), String(error));
  }
  createProcgenPlugin({ generationWorkers: 0 });
});
