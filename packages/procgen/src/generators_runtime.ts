/**
 * What `loadGenerators` installs in a World (M11 contract §2): the shipped Generators, the shipped
 * Generator Presets, the `recipe` document format and the Generation Pool factory.
 * Only `generators_loading.ts` imports this module, through `import()`, so none of it is in a
 * Game's eager chunks.
 *
 * Internal module.
 *
 * @module
 */

export { SHIPPED_GENERATORS } from "./shipped_generators.ts";
export { SHIPPED_RECIPES } from "./recipes/shipped_presets.ts";
export { recipeFormat } from "./recipes/recipe_format.ts";
export { createGenerationPool } from "./worker/generation_pool.ts";
