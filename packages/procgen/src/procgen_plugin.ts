/**
 * Plugin "procgen" (M03 contract §5, M11 contract §2, §6.2, §7): the Components `kitGrid` and
 * `recipe`, and the Resources `generators` (the Game's own Generators, then the shipped ones),
 * `recipes` (the Recipe library) and `generationPool` (a lazy handle; no worker starts until
 * something calls `get()`).
 *
 * The shipped Generators, the shipped Generator Presets, the `recipe` document format and the pool
 * code arrive with `loadGenerators(world)` (`generators_loading.ts`), a dynamic `import()` the engine
 * awaits in `start()`, so this module keeps a Game's eager chunks small.
 *
 * @module
 */

import {
  definePlugin,
  defineResource,
  type Plugin,
  type WorkQueue,
  type World,
} from "@toyart/core";
import type { Generator } from "./generator.ts";
import { createGeneratorRegistry, type GeneratorRegistry } from "./generator_registry.ts";
import {
  type GeneratorsRuntimeModule,
  generatorsRuntimeOf,
  loadGenerators,
  SHIPPED_GENERATOR_NAMES,
} from "./generators_loading.ts";
import { KitGrid } from "./kit/kit_grid_component.ts";
import { CriticalInputComponent } from "./critical/critical_input_component.ts";
import { RecipeComponent } from "./recipe_component.ts";
import { createRecipeLibrary, type RecipeLibrary } from "./recipes/recipe_library.ts";
import { startupErrors } from "./startup_errors.ts";
import { sessionGenerationCacheOf } from "./cache/session_cache.ts";
import type { GenerationPool } from "./worker/generation_pool.ts";
import { checkGenerationPoolSize } from "./worker/generation_pool_size.ts";

/** The Resource `generationPool`: creates the Generation Pool on first use. */
export interface GenerationPoolHandle {
  /**
   * Creates the pool on first call (options from createProcgenPlugin), then returns it. Needs the
   * generation code: before `loadGenerators(world)` resolved it throws TAE7915.
   */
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
  /** Pool size override, an integer in 0..4 (anything else: TAE7916); 0 runs generation inline. */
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

/** The installed generation code of `world`; TAE7915 naming `api` before it is loaded. */
function loadedRuntime(world: World, api: string): GeneratorsRuntimeModule {
  const runtime = generatorsRuntimeOf(world);
  if (runtime === null) throw startupErrors.generatorsNotLoaded({ api });
  return runtime;
}

/**
 * Plugin "procgen": Resources "generators" (`generators`), "recipes" and "generationPool";
 * Components "kitGrid" and "recipe". `loadGenerators(world)` adds the shipped Generators, the
 * shipped Generator Presets and the `recipe` document format. The pool is
 * disposed with the World. The Plugin's `load` runs `loadGenerators`, so `Simulation.load()` (a
 * Game's `start()`) installs it. A Game Generator named like a shipped one throws TAE7903 here.
 */
export function createProcgenPlugin(options: ProcgenPluginOptions = {}): Plugin {
  const extra = options.generators ?? [];
  createGeneratorRegistry(extra); // validate now (TAE7903)
  checkGenerationPoolSize(options.generationWorkers, "createProcgenPlugin({ generationWorkers })");
  const clash = extra.find((generator) => SHIPPED_GENERATOR_NAMES.includes(generator.name));
  if (clash !== undefined) throw startupErrors.duplicateGenerator({ name: clash.name });
  const generators = defineResource("generators", {
    doc: "Cosmetic Generators by name (PROC-01): register, get, run, list.",
    create: () => createGeneratorRegistry(extra),
  });
  const recipes = defineResource("recipes", {
    doc: "Recipes and Generator Presets by name (PROC-02, PROC-16): shipped plus the Project's.",
    create: () => createRecipeLibrary(),
  });
  const generationPool = defineResource("generationPool", {
    doc: "The Generation Pool (PROC-04), created on first get(); disposed with the World.",
    create: (world) =>
      createPoolHandle(() =>
        loadedRuntime(world, "generationPool.get()").createGenerationPool({
          generators: world.resource("generators"),
          // M21 §11.3: runs with `cache: true` answer from the session Generation Cache.
          cache: sessionGenerationCacheOf(world),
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
    components: [KitGrid, RecipeComponent, CriticalInputComponent],
    resources: [generators, recipes, generationPool],
    setup(world) {
      const handle = world.resource("generationPool");
      // M24 §3.4: the pool's jobs and the session Generation Cache's writes are Work Queues.
      const work = world.resource("workQueues");
      const unregisterPool = work.register(generationPoolQueue(handle));
      const unregisterWrites = work.register(sessionGenerationCacheOf(world).writes);
      return () => {
        unregisterWrites();
        unregisterPool();
        poolStates.get(handle)?.dispose();
      };
    },
    // The generation code arrives through import(); Simulation.load() (start()) awaits it.
    load: (world) => loadGenerators(world),
  });
}

/**
 * The `generation-pool` Work Queue (M24 §3.4): the pool's queued and running jobs and cache
 * lookups (`queue.length + running + lookingUp.size`). Reading it never starts the pool: before
 * `get()` created it the queue is idle.
 */
export function generationPoolQueue(handle: GenerationPoolHandle): WorkQueue {
  return {
    name: "generation-pool",
    pending: () => (handle.started ? handle.get().pending : 0),
    completed: () => (handle.started ? handle.get().completed : 0),
    whenIdle: () => (handle.started ? handle.get().whenIdle() : Promise.resolve()),
  };
}

/** The World's Generation Pool handle (Resource `generationPool`). */
export function generationPoolOf(world: World): GenerationPoolHandle {
  return world.resource("generationPool");
}

/** The World's Recipe library (Resource `recipes`). */
export function recipesOf(world: World): RecipeLibrary {
  return world.resource("recipes");
}
