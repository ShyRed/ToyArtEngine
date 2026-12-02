/**
 * Runs any {@link GenerationJob} on the calling thread (M11 contract §7). Workers call it for
 * every job; the Generation Pool calls it for size 0 and for jobs whose Generators the worker
 * entry lacks, so inline and worker results come from the same code.
 *
 * @module
 */

import type { GeneratorRegistry } from "../generator_registry.ts";
import { mergeStaticItems } from "../mesh/static_merge.ts";
import { createRecipeLibrary } from "../recipes/recipe_library.ts";
import { runRecipe } from "../recipes/run_recipe.ts";
import type { GenerationJob, GenerationResult } from "./generation_job.ts";

/** Runs `job` with `generators`; a recipe job builds its own library from `job.recipes`. */
export function runGenerationJob(
  job: GenerationJob,
  generators: GeneratorRegistry,
): GenerationResult {
  switch (job.kind) {
    case "recipe": {
      const library = createRecipeLibrary(job.recipes);
      const output = runRecipe({ library, generators }, job.recipe, {
        seed: job.seed,
        overrides: job.overrides,
        input: job.input,
      });
      return { kind: "recipe", output };
    }
    case "generator":
      return {
        kind: "generator",
        output: generators.run(job.generator, job.seed, job.params, job.input),
      };
    case "merge":
      return { kind: "merge", parts: mergeStaticItems(job.items) };
  }
}

/** A short label of a job for TAE7911 messages: "recipe village.sample", "generator plant". */
export function describeJob(job: GenerationJob): string {
  switch (job.kind) {
    case "recipe":
      return `recipe ${job.recipe}`;
    case "generator":
      return `generator ${job.generator}`;
    case "merge":
      return `merge of ${job.items.length} item(s)`;
  }
}

/** The seed of a job (0 for merges), for TAE7911 messages. */
export function seedOfJob(job: GenerationJob): number {
  return job.kind === "merge" ? 0 : job.seed;
}
