/**
 * The engine's generation code (M11 contract §12): Kit Grid colliders, Project Recipes and
 * `game.generation.run()`. `generation_wiring.ts` loads this module through `import()` together with
 * `@toyart/procgen`'s generation code, so neither is in a Game's eager chunks.
 *
 * Internal module.
 *
 * @module
 */

export { syncKitGridColliders } from "./kit_grid_colliders.ts";
export { applyRecipeChange, registerProjectRecipes } from "./project_recipes.ts";
export { runGameRecipe } from "./generation_run.ts";
