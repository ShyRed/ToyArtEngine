/**
 * The body of `game.generation.run()` (M11 contract §12.3): looks the Recipe up (TAE7905 before a
 * job starts), builds a `recipe` job with the Recipe's closure and runs it through the Generation
 * Pool. Loaded with the generation code (`generation_glue.ts`); the facade awaits that first.
 *
 * Internal module.
 *
 * @module
 */

import type { World } from "@toyart/core";
import {
  type GenerationJob,
  generationPoolOf,
  type RecipeInput,
  type RecipeOutput,
  recipesOf,
} from "@toyart/procgen";
import { DEFAULT_RECIPE_SIZE } from "@toyart/procgen/generators";
import type { GameRecipeRunOptions } from "./generation_facade.ts";

/** Runs `recipe` through the World's Generation Pool and returns its output. */
export async function runGameRecipe(
  world: World,
  recipe: string,
  options: GameRecipeRunOptions,
): Promise<RecipeOutput> {
  const recipes = recipesOf(world);
  const document = recipes.get(recipe); // TAE7905 before any job starts
  const overrides = options.overrides ?? {};
  const job: GenerationJob = {
    kind: "recipe",
    recipe,
    seed: options.seed ?? document.seed ?? 0,
    overrides,
    input: recipeInput(options.input),
    recipes: recipes.closure(recipe, { generators: world.resource("generators"), overrides }),
  };
  const result = await generationPoolOf(world).get().run(
    job,
    options.signal === undefined ? {} : { signal: options.signal },
  );
  if (result.kind !== "recipe") throw new Error(`Expected a recipe result, got ${result.kind}`);
  return result.output;
}

/** A complete RecipeInput from a partial one (the defaults of runRecipe). */
function recipeInput(input: Partial<RecipeInput> = {}): RecipeInput {
  return {
    size: input.size ?? DEFAULT_RECIPE_SIZE,
    avoid: input.avoid ?? [],
    ...(input.critical === undefined ? {} : { critical: input.critical }),
  };
}
