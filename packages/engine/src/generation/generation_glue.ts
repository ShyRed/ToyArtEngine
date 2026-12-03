/**
 * The engine's generation code (M11 contract §12): Kit Grid colliders, Project Recipes,
 * `game.generation.run()`, the Critical Data dressing (M12 §13.1) and the Open World streaming
 * Frame (M13 §8.2). `generation_wiring.ts` loads this module through `import()` together with
 * `@toyart/procgen`'s generation code, so neither is in a Game's eager chunks.
 *
 * Internal module.
 *
 * @module
 */

export { syncKitGridColliders } from "./kit_grid_colliders.ts";
export { applyRecipeChange, registerProjectRecipes } from "./project_recipes.ts";
export { runGameRecipe } from "./generation_run.ts";
export { syncCriticalContent } from "../critical/critical_sync.ts";
export { holdCriticalCharacters } from "../critical/critical_hold.ts";
export { streamOpenWorld } from "../open_world/open_world_stream.ts";
