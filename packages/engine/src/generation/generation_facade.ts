/**
 * `game.generation` (M11 contract §12.3): the Recipe library, running a Recipe through the
 * Generation Pool (or inline), waiting until generated content is applied, and counters.
 *
 * The facade reaches the pool only through the `generationPool` Resource, so reading `stats()` or
 * awaiting `whenIdle()` never starts a worker (invariant 7); `run()` does, because it runs a job.
 *
 * @module
 */

import type { Seed, World } from "@toyart/core";
import {
  DEFAULT_RECIPE_SIZE,
  type GenerationJob,
  generationPoolOf,
  type RecipeInput,
  type RecipeLibrary,
  type RecipeOutput,
  recipesOf,
} from "@toyart/procgen";
import { generatedContentOf, generatedContentStats } from "./generated_content_seam.ts";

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
  /** Resolves when no job is pending and no result waits to be applied. */
  whenIdle(): Promise<void>;
  /** Pool size, pending jobs, applied results, batches and instances. */
  stats(): GenerationStats;
}

/** Rounds `whenIdle()` waits at most: a result applied in one round may queue another job. */
const MAX_IDLE_ROUNDS = 64;

/** Creates `game.generation` for a World with the procgen Plugin. */
export function createGenerationFacade(world: World): GenerationFacade {
  const recipes = recipesOf(world);
  const handle = generationPoolOf(world);
  const poolPending = () => (handle.started ? handle.get().pending : 0);

  return {
    recipes,
    async run(recipe, options = {}) {
      const document = recipes.get(recipe); // TAE7905 before any job starts
      const job: GenerationJob = {
        kind: "recipe",
        recipe,
        seed: options.seed ?? document.seed ?? 0,
        overrides: options.overrides ?? {},
        input: recipeInput(options.input),
        recipes: recipes.closure(recipe),
      };
      const result = await handle.get().run(
        job,
        options.signal === undefined ? {} : { signal: options.signal },
      );
      if (result.kind !== "recipe") throw new Error(`Expected a recipe result, got ${result.kind}`);
      return result.output;
    },
    async whenIdle() {
      for (let round = 0; round < MAX_IDLE_ROUNDS; round++) {
        if (handle.started) await handle.get().whenIdle();
        const content = generatedContentOf(world);
        if (content !== null) await content.whenIdle();
        if (poolPending() === 0 && (content?.stats().pendingJobs ?? 0) === 0) return;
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
      };
    },
  };
}

/** A complete RecipeInput from a partial one (the defaults of runRecipe). */
function recipeInput(input: Partial<RecipeInput> = {}): RecipeInput {
  return {
    size: input.size ?? DEFAULT_RECIPE_SIZE,
    avoid: input.avoid ?? [],
    ...(input.critical === undefined ? {} : { critical: input.critical }),
  };
}
