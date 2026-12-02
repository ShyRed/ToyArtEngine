/**
 * The closure of a run (M11 contract §6.2, §7): Recipes named by a Generator's `recipeParams`
 * through its default or an override travel with a generation job, so a worker's library built
 * from `job.recipes` runs the job exactly like the full library.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { SHIPPED_GENERATORS } from "../shipped_generators.ts";
import type { GenerationJob } from "../worker/generation_job.ts";
import { runGenerationJob } from "../worker/inline_runner.ts";
import type { RecipeDocument } from "./recipe_document.ts";
import { createRecipeLibrary } from "./recipe_library.ts";
import { SHIPPED_RECIPES } from "./shipped_presets.ts";
import { stepRecipe } from "./test_recipes.ts";

const generators = createGeneratorRegistry(SHIPPED_GENERATORS);
const cottage = SHIPPED_RECIPES.find((recipe) => recipe.name === "house.cottage")!;

/** A copy of house.cottage without `kit`, so the building Generator's default names the Kit Set. */
const defaultKit: RecipeDocument = (() => {
  const { kit: _kit, ...params } = cottage.params;
  return { ...cottage, name: "house.default-kit", params: { ...params, floors: 2 } };
})();

const village = stepRecipe("village.houses", [{
  id: "houses",
  side: "cosmetic",
  generator: "decorScatter",
  generatorVersion: 1,
  params: { minDistance: 6 },
  input: { points: null, avoid: [] },
  place: [{ recipe: "house.cottage", weight: 1, variants: 1, variation: {} }],
}]);

const library = createRecipeLibrary([...SHIPPED_RECIPES, defaultKit, village]);

function names(recipes: readonly RecipeDocument[]): string[] {
  return recipes.map((recipe) => recipe.name);
}

/** The job a Game or render sends, its Recipes from the run's closure. */
function job(
  recipe: string,
  overrides: Record<string, unknown> = {},
): Extract<GenerationJob, { kind: "recipe" }> {
  return {
    kind: "recipe",
    recipe,
    seed: 7,
    overrides,
    input: { size: { x: 16, y: 16 }, avoid: [] },
    recipes: library.closure(recipe, { generators, overrides }),
  };
}

/** The same job run against the full library: what the job must equal. */
function expected(recipe: string, overrides: Record<string, unknown> = {}) {
  return runGenerationJob({
    ...job(recipe, overrides),
    recipes: SHIPPED_RECIPES.concat(defaultKit, village),
  }, generators);
}

Deno.test("closure: a Recipe param from the Generator default adds its Recipe", () => {
  assertEquals(names(library.closure("house.default-kit", { generators })), [
    "house.default-kit",
    "kit.cottage",
  ]);
  assertEquals(
    runGenerationJob(job("house.default-kit"), generators),
    expected("house.default-kit"),
  );
});

Deno.test("closure: an override of a Recipe param adds the overriding Recipe", () => {
  const overrides = { kit: "kit.hedge" };
  assertEquals(names(library.closure("house.cottage", { generators, overrides })), [
    "house.cottage",
    "kit.cottage",
    "kit.hedge",
  ]);
  assertEquals(
    runGenerationJob(job("house.cottage", overrides), generators),
    expected("house.cottage", overrides),
  );
});

Deno.test("closure: a scoped override reaches a placed Recipe's Recipe param", () => {
  const overrides = { "house.cottage.kit": "kit.hedge" };
  assertEquals(names(library.closure("village.houses", { generators, overrides })), [
    "house.cottage",
    "kit.cottage",
    "kit.hedge",
    "village.houses",
  ]);
  assertEquals(
    runGenerationJob(job("village.houses", overrides), generators),
    expected("village.houses", overrides),
  );
  // A key scoped to another Recipe changes nothing here.
  assertEquals(
    names(
      library.closure("village.houses", { generators, overrides: { "kit.x.kit": "kit.hedge" } }),
    ),
    ["house.cottage", "kit.cottage", "village.houses"],
  );
});

Deno.test("closure: an override naming no registered Recipe is left to the run", () => {
  assertEquals(
    names(library.closure("house.cottage", { generators, overrides: { kit: "kit.nope" } })),
    ["house.cottage", "kit.cottage"],
  );
});
