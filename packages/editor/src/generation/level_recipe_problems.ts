/**
 * The Problems panel's Level Recipe checks (M12 §12.5, §14): TAE7918 when `settings.recipe.name`
 * is not a registered Recipe, TAE7919 for each override key whose step does not exist in the
 * Recipe, or (cosmetic steps) whose param is not in the step Generator's schema. Critical params are
 * checked by the server (TAE8944), not here.
 *
 * @module
 */

import { didYouMean, formatDidYouMean, type World } from "@toyart/core";
import type { GeneratorRegistry, RecipeLibrary } from "@toyart/procgen";
import type { LevelSettings } from "@toyart/world";
import type { EditorProblem } from "../problems/problems.ts";
import { recipeSettingOf } from "./level_recipe_setting.ts";

/** The World's Resource `name` when the Game registers it, else null. */
function resourceOf<T>(world: World, name: "recipes" | "generators"): T | null {
  const has = world.registry.resources().some((resource) => resource.name === name);
  return has ? world.resource(name) as T : null;
}

/** Why override `key` does not apply to Recipe `name`, or null when it names a real step param. */
function overrideProblem(
  library: RecipeLibrary,
  generators: GeneratorRegistry | null,
  name: string,
  key: string,
): string | null {
  const dot = key.indexOf(".");
  const stepId = dot < 0 ? key : key.slice(0, dot);
  const param = dot < 0 ? "" : key.slice(dot + 1);
  const step = library.get(name).steps.find((candidate) => candidate.id === stepId);
  if (step === undefined) return `the Recipe has no step "${stepId}"`;
  if (step.side === "critical" || generators === null || !generators.has(step.generator)) {
    return null;
  }
  const fields = generators.get(step.generator).params as Readonly<Record<string, unknown>>;
  return Object.hasOwn(fields, param)
    ? null
    : `Generator "${step.generator}" has no param "${param}"`;
}

/** The Level Recipe problems of `settings` (none without a Recipe or a `recipes` Resource). */
export function levelRecipeProblems(world: World, settings: LevelSettings): EditorProblem[] {
  const setting = recipeSettingOf(settings);
  const library = resourceOf<RecipeLibrary>(world, "recipes");
  if (setting === null || library === null) return [];
  if (!library.has(setting.name)) {
    const names = library.list().map((summary) => summary.name);
    return [{
      code: "TAE7918",
      severity: "error",
      message: `No Recipe "${setting.name}" is registered.${
        formatDidYouMean(didYouMean(setting.name, names))
      }`,
    }];
  }
  const generators = resourceOf<GeneratorRegistry>(world, "generators");
  const problems: EditorProblem[] = [];
  for (const key of Object.keys(setting.overrides).sort()) {
    const reason = overrideProblem(library, generators, setting.name, key);
    if (reason === null) continue;
    problems.push({
      code: "TAE7919",
      severity: "warning",
      message: `Level Recipe "${setting.name}": override "${key}" is ignored: ${reason}.`,
    });
  }
  return problems;
}
