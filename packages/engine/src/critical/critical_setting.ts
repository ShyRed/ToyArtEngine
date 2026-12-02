/**
 * The Level Recipe setting on the client (M12 contract §5.1, §12.5): reading `settings.recipe`,
 * the Level Recipe checks TAE7918 (unknown Recipe) and TAE7919 (an override naming no step or
 * param), and splitting overrides into critical ones (the server's) and cosmetic ones (applied
 * to the Level Recipe Entity, local and instant).
 *
 * Loads with the generation code. Internal module.
 *
 * @module
 */

import type { Logger, World } from "@toyart/core";
import { type RecipeDocument, type RecipeLibrary, recipesOf } from "@toyart/procgen";
import { procgenErrors } from "@toyart/procgen/generators";
import type { LevelRecipeSettingData } from "./critical_runtime.ts";

/** A checked Level Recipe: its document and the overrides by side. */
export interface CheckedLevelRecipe {
  readonly document: RecipeDocument;
  /** True when at least one step runs on the server. */
  readonly hasCriticalSteps: boolean;
  /** Overrides of critical steps (sent to the server by the editor's preview; unchecked here). */
  readonly critical: Readonly<Record<string, number | string | boolean>>;
  /** Overrides of cosmetic steps whose param exists (unknown ones were TAE7919 and dropped). */
  readonly cosmetic: Readonly<Record<string, number | string | boolean>>;
}

/**
 * The setting of a `settings.recipe` value, or null when absent, null or not shaped like one (the
 * Level format check of `@toyart/world` reports malformed settings as TAE7312).
 */
export function readLevelRecipeSetting(value: unknown): LevelRecipeSettingData | null {
  if (value === null || typeof value !== "object") return null;
  const { name, seed, overrides } = value as Record<string, unknown>;
  if (typeof name !== "string" || name === "" || typeof seed !== "number") return null;
  const plain: Record<string, number | string | boolean> = {};
  if (overrides !== null && typeof overrides === "object") {
    for (const [key, entry] of Object.entries(overrides)) {
      if (typeof entry === "number" || typeof entry === "string" || typeof entry === "boolean") {
        plain[key] = entry;
      }
    }
  }
  return { name, seed, overrides: plain };
}

/**
 * Resolves the setting's Recipe in `recipes` and checks its overrides (§12.5). Unknown Recipe:
 * logs TAE7918 and returns null. An override key whose step does not exist, or whose cosmetic
 * step's Generator has no such param, logs TAE7919 (warn) and is ignored; critical step params
 * are not checked on the client.
 */
export function checkLevelRecipe(
  world: World,
  setting: LevelRecipeSettingData,
  log: Logger,
): CheckedLevelRecipe | null {
  const library = recipesOf(world);
  if (!library.has(setting.name)) {
    log.warn(procgenErrors.unknownLevelRecipe({
      recipe: setting.name,
      candidates: closeNames(library, setting.name),
    }));
    return null;
  }
  const document = library.get(setting.name);
  const critical: Record<string, number | string | boolean> = {};
  const cosmetic: Record<string, number | string | boolean> = {};
  for (const [key, value] of Object.entries(setting.overrides)) {
    const problem = overrideProblem(world, document, key);
    if (problem !== null) {
      log.warn(
        procgenErrors.unknownLevelRecipeOverride({ recipe: setting.name, key, reason: problem }),
      );
      continue;
    }
    const step = document.steps.find((s) => s.id === key.slice(0, key.indexOf(".")))!;
    (step.side === "critical" ? critical : cosmetic)[key] = value;
  }
  return {
    document,
    hasCriticalSteps: document.steps.some((step) => step.side === "critical"),
    critical,
    cosmetic,
  };
}

/** Why `key` names no step or param of `document`, or null when it does. */
function overrideProblem(world: World, document: RecipeDocument, key: string): string | null {
  const dot = key.indexOf(".");
  if (dot <= 0 || dot !== key.lastIndexOf(".")) return 'the key is not "<stepId>.<param>"';
  const stepId = key.slice(0, dot);
  const param = key.slice(dot + 1);
  const step = document.steps.find((s) => s.id === stepId);
  if (step === undefined) return `the Recipe has no step "${stepId}"`;
  if (step.side === "critical") return null;
  const generators = world.resource("generators");
  if (!generators.has(step.generator)) return null; // its Generator reports itself when it runs
  const fields = generators.get(step.generator).params as Readonly<Record<string, unknown>>;
  return Object.hasOwn(fields, param)
    ? null
    : `the Generator ${step.generator} of step "${stepId}" has no param "${param}"`;
}

/** Up to three registered names sharing the most leading characters with `name`. */
function closeNames(library: RecipeLibrary, name: string): readonly string[] {
  const scored = library.list().map((summary) => {
    let common = 0;
    while (common < name.length && summary.name[common] === name[common]) common++;
    return { name: summary.name, common };
  });
  return scored.filter((s) => s.common > 0)
    .sort((a, b) => b.common - a.common || (a.name < b.name ? -1 : 1))
    .slice(0, 3)
    .map((s) => s.name);
}
