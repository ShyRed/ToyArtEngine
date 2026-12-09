/**
 * Lazy loading of the generation code (M11 contract §2, §6.2, §7): the shipped Generators, the
 * shipped Generator Presets, Recipe validation and the Generation Pool live in
 * `@toyart/procgen/generators` and reach a World through {@link loadGenerators}, a dynamic
 * `import()`, so a Game's eager chunks carry only the procgen Plugin, its Components and its
 * Resources. The engine's `start()` awaits it before the first Level loads.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type * as GeneratorsRuntime from "./generators_runtime.ts";

/** The lazily loaded module (`generators_runtime.ts`). */
export type GeneratorsRuntimeModule = typeof GeneratorsRuntime;

/**
 * Names of the shipped Generators {@link loadGenerators} registers, sorted. The Plugin refuses a
 * Game Generator with one of these names when the Game is created (TAE7903), before the code is
 * loaded.
 */
export const SHIPPED_GENERATOR_NAMES: readonly string[] = [
  "building",
  "cactus",
  "cutoutOutline",
  "decorScatter",
  "kitPiece",
  "mushroom",
  "plant",
  "rock",
  "rockStack",
  "scatterPoints",
  "terrainDressing",
  "toyFigure",
  "toyPrimitive",
];

const loads = new WeakMap<World, Promise<void>>();
const installed = new WeakMap<World, GeneratorsRuntimeModule>();

function hasResource(world: World, name: string): boolean {
  return world.registry.resources().some((resource) => resource.name === name);
}

/**
 * Installs the generation code in `world` once: what {@link loadGenerators} does after its
 * `import()`. `installGenerators` (`@toyart/procgen/generators`) calls it with the statically
 * imported module.
 */
export function installGeneratorsRuntime(world: World, runtime: GeneratorsRuntimeModule): void {
  if (installed.has(world) || !hasResource(world, "generators")) return;
  const generators = world.resource("generators");
  for (const generator of runtime.SHIPPED_GENERATORS) generators.register(generator);
  const recipes = world.resource("recipes");
  for (const document of runtime.SHIPPED_RECIPES) recipes.register(document, "engine");
  if (hasResource(world, "assets")) world.resource("assets").formats.register(runtime.recipeFormat);
  installed.set(world, runtime);
  if (!loads.has(world)) loads.set(world, Promise.resolve());
}

/**
 * Loads `@toyart/procgen/generators` once per World and installs it: registers the shipped
 * Generators in `generators`, the shipped Generator Presets in `recipes` (origin "engine") and the `recipe`
 * document format (when the World has the assets Plugin), and lets `generationPool.get()` create
 * the pool. Later calls return the same promise. A started Game has already awaited it; tests and
 * tools that build a World with the procgen Plugin await it (or call `installGenerators`) before
 * using shipped content.
 */
export function loadGenerators(world: World): Promise<void> {
  let load = loads.get(world);
  if (load === undefined) {
    load = hasResource(world, "generators")
      ? import("./generators_runtime.ts").then((runtime) =>
        installGeneratorsRuntime(world, runtime)
      )
      : Promise.resolve();
    loads.set(world, load);
  }
  return load;
}

/** True once {@link loadGenerators} finished installing the generation code in `world`. */
export function generatorsLoaded(world: World): boolean {
  return installed.has(world);
}

/** The installed generation code of `world`, or null before {@link loadGenerators} finished. */
export function generatorsRuntimeOf(world: World): GeneratorsRuntimeModule | null {
  return installed.get(world) ?? null;
}
