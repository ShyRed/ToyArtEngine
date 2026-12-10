/**
 * `game.generation` (M11 contract §12.3): the Recipe library, running a Recipe through the
 * Generation Pool (or inline), waiting until generated content is applied, and counters.
 *
 * The facade reaches the pool only through the `generationPool` Resource, so reading `stats()` or
 * awaiting `whenIdle()` never starts a worker (invariant 7); `run()` does, because it runs a job.
 * `run()`'s body loads with the generation code (`generation_run.ts`); a started Game has it.
 *
 * Since M21 (§11.3): `cache` switches the World's session Generation Cache (Texture Bakes and Toy
 * Figures) on or off, and the facade gives that cache `ENGINE_VERSION`, whose major.minor goes
 * into every key. `whenIdle()` also waits for the Toy Figures being generated (M21 §9.1: "Toy
 * Figures are ready when `generation.whenIdle()` resolves").
 *
 * Since M24 (§3.3): `whenIdle()` is `game.work.settle({ queues: GENERATION_QUEUES })` over the
 * registered ones of {@link GENERATION_QUEUES}, repeated until it settles (it never times out).
 * Texture Bakes and Impostors drain there, so the Level warm-up waits through
 * {@link GenerationFacadeInternal.whenContentIdle} instead, which leaves cache misses deferred.
 *
 * @module
 */

import type { Seed, World } from "@toyart/core";
import {
  generationPoolOf,
  type RecipeInput,
  type RecipeLibrary,
  type RecipeOutput,
  recipesOf,
  sessionGenerationCacheOf,
} from "@toyart/procgen";
import { TOY_FIGURE_MODELS_RESOURCE } from "@toyart/render";
import { ENGINE_VERSION } from "../engine_version.g.ts";
import { type ToyFigureModels, toyFigureModelsOf } from "../figures/toy_figure_models.ts";
import { generatedContentOf, generatedContentStats } from "./generated_content_seam.ts";
import { loadGeneration } from "./generation_wiring.ts";

/** Options of {@link GenerationFacade.run}. */
export interface GameRecipeRunOptions {
  /** The Recipe seed; default the Recipe's own seed, else 0. */
  readonly seed?: Seed;
  /** Override keys of `runRecipe` ("param", "<stepId>.<param>", "<recipeName>.<param>"). */
  readonly overrides?: Readonly<Record<string, unknown>>;
  /** Area and avoid shapes; default a 64 m square without avoid shapes. */
  readonly input?: Partial<RecipeInput>;
  /** Aborting rejects the returned promise with an AbortError DOMException. */
  readonly signal?: AbortSignal;
}

/** What `game.generation.stats()` reports. */
export interface GenerationStats {
  /** Workers of the Generation Pool; 0 until the pool starts, and when it runs inline. */
  readonly poolSize: number;
  /** Jobs queued or running in the pool. */
  readonly pending: number;
  /** Results render applied since start. */
  readonly applied: number;
  /** Instanced batches render draws. */
  readonly batches: number;
  /** Instances in those batches. */
  readonly instances: number;
  /**
   * Since M13 (§8.6): per-job worker time of the Generation Pool, ms (inline time when it runs
   * inline): the last job, the largest and the count. Zero until the pool starts.
   */
  readonly jobMs: { readonly last: number; readonly max: number; readonly jobs: number };
}

/** `game.generation`: Recipes, running them, and waiting for generated content. */
export interface GenerationFacade {
  /** The Resource "recipes" (also `world.resource("recipes")`): shipped and Project Recipes. */
  readonly recipes: RecipeLibrary;
  /**
   * Runs a Recipe through the Generation Pool (inline when the pool has no workers) and returns
   * its output. Unknown Recipe: TAE7905; a failed job: TAE7911.
   */
  run(recipe: string, options?: GameRecipeRunOptions): Promise<RecipeOutput>;
  /**
   * Resolves when no job is pending, no result waits to be applied and, since M21 (§9.1), no Toy
   * Figure is being generated.
   */
  whenIdle(): Promise<void>;
  /** Pool size, pending jobs, applied results, batches and instances. */
  stats(): GenerationStats;
  /**
   * Since M21 (§11.3): the Generation Cache (IndexedDB `toyart-generation`) serves Texture Bakes
   * and Toy Figures when true (default). `false` bypasses it for the rest of the session (cold
   * measurements, tests): nothing is looked up or stored. `?nocache=1` starts a browser Game with
   * it off.
   */
  cache: boolean;
}

/** The Work Queues `generation.whenIdle()` settles (M24 §3.3), where registered. */
export const GENERATION_QUEUES: readonly string[] = [
  "generation-pool",
  "generated-content",
  "toy-figures",
  "texture-bakes",
  "impostor-bakes",
];

/** Timeout of one settle round of `whenIdle()`; it settles again until it is settled, ms. */
const IDLE_SETTLE_TIMEOUT_MS = 60_000;

/** The engine's view of the facade: the Level warm-up's wait. */
export interface GenerationFacadeInternal extends GenerationFacade {
  /**
   * Resolves when no pool job is pending, no result waits to be applied and no Toy Figure is being
   * generated (the M21 `whenIdle`): the Level warm-up's step 1, which must not drain bakes.
   */
  whenContentIdle(): Promise<void>;
}

/** Rounds `whenContentIdle()` waits at most: a result applied in one round may queue another job. */
const MAX_IDLE_ROUNDS = 64;

/** The World's Toy Figure store, or null when no Plugin registered it. */
function figuresOf(world: World): ToyFigureModels | null {
  const registered = world.registry.resources().some((resource) =>
    resource.name === TOY_FIGURE_MODELS_RESOURCE
  );
  return registered ? toyFigureModelsOf(world) : null;
}

/** Creates `game.generation` for a World with the procgen Plugin. */
export function createGenerationFacade(world: World): GenerationFacadeInternal {
  const recipes = recipesOf(world);
  const handle = generationPoolOf(world);
  const poolPending = () => (handle.started ? handle.get().pending : 0);
  const cache = sessionGenerationCacheOf(world);
  cache.engineVersion = ENGINE_VERSION;

  return {
    get cache(): boolean {
      return cache.enabled;
    },
    set cache(on: boolean) {
      cache.enabled = on;
    },
    recipes,
    async run(recipe, options = {}) {
      const code = await loadGeneration(world);
      return code.runGameRecipe(world, recipe, options);
    },
    async whenIdle() {
      const work = world.resource("workQueues");
      for (;;) {
        // Every round: a render queue may be unregistered (Device Loss) or registered meanwhile.
        const registered = new Set(work.list().map((queue) => queue.name));
        const queues = GENERATION_QUEUES.filter((name) => registered.has(name));
        const report = await work.settle({ queues, timeoutMs: IDLE_SETTLE_TIMEOUT_MS });
        if (report.settled) return;
      }
    },
    async whenContentIdle() {
      for (let round = 0; round < MAX_IDLE_ROUNDS; round++) {
        if (handle.started) await handle.get().whenIdle();
        const content = generatedContentOf(world);
        if (content !== null) await content.whenIdle();
        // M21 §9.1: Toy Figures build through the glue and the pool; a Tick requests them.
        const figures = figuresOf(world);
        if (figures !== null) await figures.whenIdle();
        if (
          poolPending() === 0 && (content?.stats().pendingJobs ?? 0) === 0 &&
          (figures?.pending ?? 0) === 0
        ) return;
      }
    },
    stats() {
      const content = generatedContentStats(world);
      return {
        poolSize: handle.started ? handle.get().size : 0,
        pending: poolPending(),
        applied: content.appliedJobs,
        batches: content.batches,
        instances: content.instances,
        jobMs: handle.started ? { ...handle.get().jobMs } : { last: 0, max: 0, jobs: 0 },
      };
    },
  };
}
