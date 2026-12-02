/**
 * Test-only helpers: shipped Generator Preset params with ranges sampled at their minimum or
 * maximum (the Recipe resolver of stream A samples them by seed), and the input a Generator with
 * `recipeParams` gets.
 *
 * @module
 */

import type { Generator } from "../generator.ts";
import type { RecipeDocument } from "./recipe_document.ts";
import { SHIPPED_RECIPES } from "./shipped_presets.ts";

/** Which end of every `[min, max]` range to take. */
export type RangeEnd = "min" | "max";

/** The shipped preset `name`; throws when unknown. */
export function shippedPreset(name: string): RecipeDocument {
  const recipe = SHIPPED_RECIPES.find((candidate) => candidate.name === name);
  if (recipe === undefined) throw new Error(`no shipped preset ${name}`);
  return recipe;
}

/** The preset's params (extends chain merged root first) with every range at `end`. */
export function presetParams(recipe: RecipeDocument, end: RangeEnd): Record<string, unknown> {
  const base = recipe.extends === null ? {} : presetParams(shippedPreset(recipe.extends), end);
  const params: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(recipe.params)) {
    params[key] = isRange(value) ? value[end === "min" ? 0 : 1] : value;
  }
  return params;
}

/** The input of a Generator with `recipeParams`: each named Recipe's params, sampled at `end`. */
export function presetInput(
  generator: Generator,
  params: Readonly<Record<string, unknown>>,
  end: RangeEnd,
): unknown {
  if (generator.recipeParams === undefined || generator.recipeParams.length === 0) return undefined;
  const recipes: Record<string, { params: Record<string, unknown> }> = {};
  for (const param of generator.recipeParams) {
    const name = params[param];
    if (typeof name === "string") {
      recipes[param] = { params: presetParams(shippedPreset(name), end) };
    }
  }
  return { recipes };
}

/** True for a `[min, max]` number pair. */
export function isRange(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every((v) => typeof v === "number");
}
