/**
 * Plugin "procgen" (M03 contract §5, M11 contract §6.2, §7): the `recipe` document format, the
 * Components `kitGrid` and `recipe`, and the Resources `generators` (shipped plus the Game's own
 * Generators), `recipes` (the Recipe library, starting with the shipped Generator Presets) and
 * `generationPool` (a lazy handle; no worker starts until something calls `get()`).
 *
 * @module
 */

import { definePlugin, defineResource, type Plugin, type World } from "@toyart/core";
import type { Generator } from "./generator.ts";
import { createGeneratorRegistry, type GeneratorRegistry } from "./generator_registry.ts";
import { KitGrid } from "./kit/kit_grid_component.ts";
import { RecipeComponent } from "./recipe_component.ts";
import { recipeFormat } from "./recipes/recipe_format.ts";
import { createRecipeLibrary, type RecipeLibrary } from "./recipes/recipe_library.ts";
import { SHIPPED_RECIPES } from "./recipes/shipped_presets.ts";
import { SHIPPED_GENERATORS } from "./shipped_generators.ts";
import { createGenerationPool, type GenerationPool } from "./worker/generation_pool.ts";

export { SHIPPED_GENERATORS } from "./shipped_generators.ts";

/** The Resource `generationPool`: creates the Generation Pool on first use. */
export interface GenerationPoolHandle {
  /** Creates the pool on first call (options from createProcgenPlugin), then returns it. */
  get(): GenerationPool;
  /** True once get() has created the pool. */
  readonly started: boolean;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    generators: GeneratorRegistry;
    recipes: RecipeLibrary;
    generationPool: GenerationPoolHandle;
  }
}

/** Options of {@link createProcgenPlugin}. */
export interface ProcgenPluginOptions {
  /** The Game's own Generators, registered after the shipped ones. */
  readonly generators?: readonly Generator[];
  /** Worker factory for Games with their own Generators (a module calling serveGenerationWorker). */
  readonly generationWorker?: () => Worker;
  /** Pool size override; 0 runs generation inline. */
  readonly generationWorkers?: number;
}

/** A lazy pool handle plus the disposer the Plugin runs with the World's teardown. */
interface PoolHandleState {
  readonly handle: GenerationPoolHandle;
  dispose(): void;
}

const poolStates = new WeakMap<GenerationPoolHandle, PoolHandleState>();

function createPoolHandle(create: () => GenerationPool): GenerationPoolHandle {
  let pool: GenerationPool | null = null;
  const handle: GenerationPoolHandle = {
    get: () => (pool ??= create()),
    get started() {
      return pool !== null;
    },
  };
  poolStates.set(handle, {
    handle,
    dispose() {
      pool?.dispose();
    },
  });
  return handle;
}

/**
 * Plugin "procgen": Resources "generators" (shipped plus `generators`), "recipes" and
 * "generationPool"; Components "kitGrid" and "recipe"; registers the `recipe` document format
 * when the Game has the assets Plugin. The pool is disposed with the World.
 */
export function createProcgenPlugin(options: ProcgenPluginOptions = {}): Plugin {
  const extra = options.generators ?? [];
  createGeneratorRegistry([...SHIPPED_GENERATORS, ...extra]); // validate now (TAE7903)
  const generators = defineResource("generators", {
    doc: "Cosmetic Generators by name (PROC-01): register, get, run, list.",
    create: () => createGeneratorRegistry([...SHIPPED_GENERATORS, ...extra]),
  });
  const recipes = defineResource("recipes", {
    doc: "Recipes and Generator Presets by name (PROC-02, PROC-16): shipped plus the Project's.",
    create: () => createRecipeLibrary(SHIPPED_RECIPES),
  });
  const generationPool = defineResource("generationPool", {
    doc: "The Generation Pool (PROC-04), created on first get(); disposed with the World.",
    create: (world) =>
      createPoolHandle(() =>
        createGenerationPool({
          generators: world.resource("generators"),
          ...(options.generationWorkers === undefined ? {} : { size: options.generationWorkers }),
          ...(options.generationWorker === undefined
            ? {}
            : { createWorker: options.generationWorker }),
        })
      ),
  });
  return definePlugin({
    name: "procgen",
    doc: "Cosmetic Generators (PROC-01), Recipes (PROC-02) and the Generation Pool (PROC-04).",
    components: [KitGrid, RecipeComponent],
    resources: [generators, recipes, generationPool],
    setup(world) {
      if (world.registry.resources().some((resource) => resource.name === "assets")) {
        world.resource("assets").formats.register(recipeFormat);
      }
      const handle = world.resource("generationPool");
      return () => poolStates.get(handle)?.dispose();
    },
  });
}

/** The World's Generation Pool handle (Resource `generationPool`). */
export function generationPoolOf(world: World): GenerationPoolHandle {
  return world.resource("generationPool");
}

/** The World's Recipe library (Resource `recipes`). */
export function recipesOf(world: World): RecipeLibrary {
  return world.resource("recipes");
}
