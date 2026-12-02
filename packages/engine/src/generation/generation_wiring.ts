/**
 * The engine's generation wiring (M11 contract §12): what the engine Plugin adds for procedural
 * content. Its System `engine.kitColliders` keeps the Kit Grid colliders (§12.4), and its setup
 * keeps the Project's Recipes registered while the manifest changes (§12.2). The initial
 * registration runs in `start()` before the first Level loads ({@link registerProjectRecipesOf}),
 * so a Level naming a Project Recipe never sees it missing.
 *
 * Generation options (`generators`, `generationWorker`, `generationWorkers`) reach the procgen
 * Plugin through `collectPlugins` (`resolve_options.ts`); headless Games run generation inline.
 *
 * Internal module.
 *
 * @module
 */

import type { AnySystemDefinition, World } from "@toyart/core";
import { recipesOf } from "@toyart/procgen";
import { createKitGridCollidersSystem } from "./kit_grid_colliders.ts";
import { registerProjectRecipes, watchProjectRecipes } from "./project_recipes.ts";

/** The engine Plugin's generation Systems, by key (one set per Game). */
export function createGenerationSystems(): Readonly<Record<string, AnySystemDefinition>> {
  // A short key: the schedule table pads every row to the longest System name.
  return { kitColliders: createKitGridCollidersSystem() };
}

function hasResource(world: World, name: string): boolean {
  return world.registry.resources().some((resource) => resource.name === name);
}

/**
 * Called from the engine Plugin's setup: watches the manifest for added, changed and removed
 * Recipes. Returns the disposer.
 */
export function installGenerationWiring(world: World): () => void {
  if (!hasResource(world, "assets") || !hasResource(world, "recipes")) return () => {};
  return watchProjectRecipes(world.resource("assets"), recipesOf(world));
}

/** Registers every Project Recipe of the manifest (awaited by start() before the first Level). */
export async function registerProjectRecipesOf(world: World): Promise<void> {
  if (!hasResource(world, "assets") || !hasResource(world, "recipes")) return;
  await registerProjectRecipes(world.resource("assets"), recipesOf(world));
}
