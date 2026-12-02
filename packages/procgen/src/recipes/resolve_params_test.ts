import { assert, assertEquals, assertNotEquals, assertThrows } from "@std/assert";
import { isToyArtError, SeededRandom } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { paramSeed } from "../seeds/seed_hierarchy.ts";
import { createRecipeLibrary } from "./recipe_library.ts";
import { resolveRecipe } from "./resolve_params.ts";
import { RECIPE_TEST_GENERATORS, singleRecipe, stepRecipe } from "./test_recipes.ts";

const generators = createGeneratorRegistry(RECIPE_TEST_GENERATORS);

Deno.test("defaults ← extends chain (root first) ← params ← overrides", () => {
  const library = createRecipeLibrary([
    singleRecipe("block.base", "testBlock", { params: { size: 2, height: 3 } }),
    singleRecipe("block.mid", "testBlock", { extends: "block.base", params: { height: 4 } }),
    singleRecipe("block.top", "testBlock", { extends: "block.mid", params: { slot: "cream" } }),
  ]);
  const resolved = resolveRecipe(library, generators, "block.top", {
    overrides: { segments: 5 },
  });
  assertEquals(resolved.params, { size: 2, height: 4, segments: 5, slot: "cream" });
  assertEquals(resolved.generator, "testBlock");
  assertEquals(resolved.generatorVersion, 1);
  assertEquals(resolved.seed, 0);
  assertEquals(resolved.recipes, {});
});

Deno.test("seed: the argument, else the Recipe's, else 0", () => {
  const library = createRecipeLibrary([
    singleRecipe("block.seeded", "testBlock", { seed: 99 }),
  ]);
  assertEquals(resolveRecipe(library, generators, "block.seeded").seed, 99);
  assertEquals(resolveRecipe(library, generators, "block.seeded", { seed: 5 }).seed, 5);
});

Deno.test("[min, max] ranges are sampled per seed with paramSeed (integers inclusive)", () => {
  const library = createRecipeLibrary([
    singleRecipe("block.ranged", "testBlock", { params: { size: [1, 3], segments: [2, 4] } }),
  ]);
  const a = resolveRecipe(library, generators, "block.ranged", { seed: 11 });
  assertEquals(a.params.size, new SeededRandom(paramSeed(11, "size")).range(1, 3));
  assertEquals(a.params.segments, new SeededRandom(paramSeed(11, "segments")).int(2, 4));
  assertEquals(resolveRecipe(library, generators, "block.ranged", { seed: 11 }), a);
  const seen = new Set<unknown>();
  for (let seed = 0; seed < 50; seed++) {
    const params = resolveRecipe(library, generators, "block.ranged", { seed }).params;
    assert((params.size as number) >= 1 && (params.size as number) < 3);
    seen.add(params.segments);
  }
  assertEquals([...seen].sort(), [2, 3, 4]);
  assertNotEquals(
    resolveRecipe(library, generators, "block.ranged", { seed: 1 }).params.size,
    resolveRecipe(library, generators, "block.ranged", { seed: 2 }).params.size,
  );
});

Deno.test("TAE7904: unknown params, reversed ranges, ranges outside the field's bounds", () => {
  const library = createRecipeLibrary([
    singleRecipe("block.bad", "testBlock", {
      params: { colour: "red", size: [3, 1], height: [0, 20] },
    }),
  ]);
  const error = assertThrows(() => resolveRecipe(library, generators, "block.bad"));
  assert(isToyArtError(error, "TAE7904"));
  assertEquals(error.problems?.map((problem) => problem.path), ["colour", "size", "height"]);
});

Deno.test("TAE7902 for values the schema refuses after resolution", () => {
  const library = createRecipeLibrary([
    singleRecipe("block.big", "testBlock", { params: { size: 50 } }),
  ]);
  const error = assertThrows(() => resolveRecipe(library, generators, "block.big"));
  assert(isToyArtError(error, "TAE7902"));
});

Deno.test("TAE7907: a Recipe or a link of its chain written for another Generator Version", () => {
  const library = createRecipeLibrary([
    singleRecipe("block.old", "testBlock", { generatorVersion: 2 }),
    singleRecipe("block.child", "testBlock", { extends: "block.old" }),
  ]);
  for (const name of ["block.old", "block.child"]) {
    const error = assertThrows(() => resolveRecipe(library, generators, name));
    assert(isToyArtError(error, "TAE7907"));
  }
});

Deno.test("TAE7908: an extends loop lists the chain", () => {
  const library = createRecipeLibrary([
    singleRecipe("block.a", "testBlock", { extends: "block.b" }),
    singleRecipe("block.b", "testBlock", { extends: "block.a" }),
  ]);
  const error = assertThrows(() => resolveRecipe(library, generators, "block.a"));
  assert(isToyArtError(error, "TAE7908"));
  assert(error.message.includes("block.a -> block.b -> block.a"), error.message);
});

Deno.test("recipeParams resolve to nested Recipes; a loop through them is TAE7908", () => {
  const library = createRecipeLibrary([
    singleRecipe("echo.outer", "testEcho", { generatorVersion: 2, params: { kit: "echo.kit" } }),
    singleRecipe("echo.kit", "testEcho", { generatorVersion: 2, params: { label: "kit" } }),
    singleRecipe("echo.loop", "testEcho", { generatorVersion: 2, params: { kit: "echo.loop" } }),
  ]);
  const resolved = resolveRecipe(library, generators, "echo.outer", { seed: 3 });
  assertEquals(resolved.recipes.kit.name, "echo.kit");
  assertEquals(resolved.recipes.kit.params.label, "kit");
  assertEquals(resolved.recipes.kit.seed, paramSeed(3, "kit"));
  const error = assertThrows(() => resolveRecipe(library, generators, "echo.loop"));
  assert(isToyArtError(error, "TAE7908"));
});

Deno.test("a step Recipe, an unknown Recipe and an unknown Generator fail with their codes", () => {
  const library = createRecipeLibrary([
    stepRecipe("village.tiny", [{
      id: "points",
      side: "cosmetic",
      generator: "decorScatter",
      generatorVersion: 1,
      params: {},
      input: { points: null, avoid: [] },
      place: [],
    }]),
    singleRecipe("ghost.one", "ghost"),
  ]);
  assert(
    isToyArtError(
      assertThrows(() => resolveRecipe(library, generators, "village.tiny")),
      "TAE7904",
    ),
  );
  assert(
    isToyArtError(assertThrows(() => resolveRecipe(library, generators, "nope.nope")), "TAE7905"),
  );
  assert(
    isToyArtError(assertThrows(() => resolveRecipe(library, generators, "ghost.one")), "TAE7901"),
  );
});
