/**
 * The Level Recipe setting (`settings.recipe`, Level format v4, M12 contract §5.1): the Recipe a
 * generated Level runs, its world seed and its overrides. This module checks the format only
 * (TAE7312, every problem at once); whether the Recipe exists and the keys name real params is
 * checked where Recipes are known (procgen TAE7918/TAE7919, server TAE8944).
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { isRecord } from "../entities/document_data.ts";
import { worldErrors } from "../world_errors.ts";

/** A Level's `settings.recipe`. */
export interface LevelRecipeSetting {
  /** A Recipe name (`<kind>.<name>`, M11 §6.1). */
  readonly name: string;
  /** World seed, uint32. */
  readonly seed: number;
  /** M11 override keys: "<stepId>.<param>" (step Recipes) with number, string or boolean values. */
  readonly overrides: Readonly<Record<string, number | string | boolean>>;
}

/** The Recipe name pattern (the same as M11 Recipe names). */
export const LEVEL_RECIPE_NAME_PATTERN: RegExp = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

/** Override keys: `<stepId>.<param>`. */
export const LEVEL_RECIPE_OVERRIDE_KEY_PATTERN: RegExp = /^[a-z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*$/;

/** At most this many overrides. */
export const MAX_LEVEL_RECIPE_OVERRIDES = 256;

/** Longest string override value. */
export const MAX_LEVEL_RECIPE_STRING_LENGTH = 256;

/** Largest world seed (uint32). */
const MAX_SEED = 4294967295;

/**
 * Checks a `settings.recipe` value (null is valid: no Level Recipe) and pushes one problem per
 * finding, each message starting with "TAE7312:".
 */
export function checkLevelRecipeSetting(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
): void {
  if (value === null) return;
  const push = (at: string, message: string) =>
    problems.push({ path: at, message: `TAE7312: ${message}` });
  if (!isRecord(value)) {
    push(path, "`settings.recipe` must be { name, seed, overrides } or null");
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== "name" && key !== "seed" && key !== "overrides") {
      push(`${path}.${key}`, `unknown key "${key}"`);
    }
  }
  const name = value.name;
  if (typeof name !== "string" || !LEVEL_RECIPE_NAME_PATTERN.test(name) || name.length > 128) {
    push(`${path}.name`, "name must be a Recipe name like `yard.sample` (at most 128 characters)");
  }
  const seed = value.seed;
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    push(`${path}.seed`, `seed must be an integer 0..${MAX_SEED}`);
  }
  const overrides = value.overrides;
  if (!isRecord(overrides)) {
    push(`${path}.overrides`, "overrides must be an object of `<stepId>.<param>` keys");
    return;
  }
  const keys = Object.keys(overrides);
  if (keys.length > MAX_LEVEL_RECIPE_OVERRIDES) {
    push(
      `${path}.overrides`,
      `at most ${MAX_LEVEL_RECIPE_OVERRIDES} overrides (found ${keys.length})`,
    );
  }
  for (const key of keys) {
    const at = `${path}.overrides.${key}`;
    if (!LEVEL_RECIPE_OVERRIDE_KEY_PATTERN.test(key)) {
      push(at, `override key "${key}" must be <stepId>.<param> (camelCase parts)`);
    }
    const item = overrides[key];
    const ok = typeof item === "boolean" ||
      (typeof item === "number" && Number.isFinite(item)) ||
      (typeof item === "string" && item.length <= MAX_LEVEL_RECIPE_STRING_LENGTH);
    if (!ok) {
      push(
        at,
        `override values are finite numbers, booleans or strings of at most ${MAX_LEVEL_RECIPE_STRING_LENGTH} characters`,
      );
    }
  }
}

/**
 * Throws TAE7312 (`worldErrors.invalidLevelRecipe`, all problems at once) unless `value` is a
 * valid `settings.recipe` (or null); returns it typed.
 */
export function assertLevelRecipeSetting(
  level: string,
  value: unknown,
): LevelRecipeSetting | null {
  const problems: ValidationProblem[] = [];
  checkLevelRecipeSetting(value, "settings.recipe", problems);
  if (problems.length > 0) {
    throw worldErrors.invalidLevelRecipe({
      level,
      problems: problems.map((problem) =>
        `${problem.path}: ${problem.message.replace(/^TAE7312: /, "")}`
      ),
    });
  }
  return value as LevelRecipeSetting | null;
}
