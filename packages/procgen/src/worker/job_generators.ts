/**
 * The Generators a generation job needs (by `name@version`), so the Generation Pool can run jobs
 * the worker entry cannot serve inline (M11 contract §7).
 *
 * @module
 */

import type { GeneratorRegistry } from "../generator_registry.ts";
import type { GenerationJob } from "./generation_job.ts";

/** The id of a Generator as registered, or `<name>@?` when the registry lacks it. */
function idOf(name: string, generators: GeneratorRegistry): string {
  return generators.has(name) ? generators.get(name).id : `${name}@?`;
}

/** Every Generator `job` runs, as sorted, distinct `name@version` ids. */
export function generatorsOfJob(job: GenerationJob, generators: GeneratorRegistry): string[] {
  const names = new Set<string>();
  if (job.kind === "generator") names.add(job.generator);
  if (job.kind === "recipe") {
    for (const recipe of job.recipes) {
      if (recipe.generator !== null) names.add(recipe.generator);
      for (const step of recipe.steps) if (step.side === "cosmetic") names.add(step.generator);
    }
  }
  return [...names].map((name) => idOf(name, generators)).sort();
}
