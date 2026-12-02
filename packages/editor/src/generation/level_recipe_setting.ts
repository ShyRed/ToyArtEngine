/**
 * The Level Recipe setting as the editor's Generation section edits it (M12 §5.1, §14):
 * `settings.recipe = { name, seed, overrides } | null`, read from and written to the working Level
 * settings, plus the comparisons the live preview needs.
 *
 * @module
 */

import type { LevelRecipeSetting, LevelSettings } from "@toyart/world";

export type { LevelRecipeSetting } from "@toyart/world";

/** One override value of a Level Recipe (M11 override keys `<stepId>.<param>`). */
export type LevelRecipeOverrideValue = number | string | boolean;

/** What `game.critical.preview` answers (M12 §13.5). */
export interface CriticalPreviewResult {
  readonly ok: boolean;
  /** The error code when not ok ("TAE8948"), else "". */
  readonly code: string;
  /** The Critical Data revision the preview produced. */
  readonly revision: number;
}

/** Largest world seed (uint32). */
export const MAX_LEVEL_RECIPE_SEED = 0xFFFF_FFFF;

/** True for a plain object. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The Level Recipe setting of `settings`, or null when it has none (absent or null). A value that
 * is not a `{ name, seed, overrides }` object is treated as none: the Level format check reports
 * it (TAE7312).
 */
export function recipeSettingOf(settings: LevelSettings | undefined): LevelRecipeSetting | null {
  const recipe: unknown = settings?.recipe;
  if (!isRecord(recipe) || typeof recipe.name !== "string" || typeof recipe.seed !== "number") {
    return null;
  }
  const overrides: Record<string, LevelRecipeOverrideValue> = {};
  if (isRecord(recipe.overrides)) {
    for (const [key, value] of Object.entries(recipe.overrides)) {
      if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") {
        overrides[key] = value;
      }
    }
  }
  return { name: recipe.name, seed: recipe.seed, overrides };
}

/**
 * The settings patch that stores `setting` (null removes `settings.recipe`, so a Level without a
 * Recipe stays as it was saved before M12).
 */
export function recipeSettingsPatch(setting: LevelRecipeSetting | null): Partial<LevelSettings> {
  return { recipe: setting ?? undefined };
}

/** `setting` with override `key` set to `value`, or removed with `undefined`. */
export function withOverride(
  setting: LevelRecipeSetting,
  key: string,
  value: LevelRecipeOverrideValue | undefined,
): LevelRecipeSetting {
  const overrides = { ...setting.overrides };
  if (value === undefined) delete overrides[key];
  else overrides[key] = value;
  return { ...setting, overrides };
}

/** Canonical JSON of a setting (overrides sorted by key); "null" for none. */
export function canonicalRecipeSetting(setting: LevelRecipeSetting | null): string {
  if (setting === null) return "null";
  const keys = Object.keys(setting.overrides).sort();
  const overrides = keys.map((key) => [key, setting.overrides[key]]);
  return JSON.stringify([setting.name, setting.seed, overrides]);
}

/** True when both settings are equal (override order does not matter). */
export function sameRecipeSetting(
  a: LevelRecipeSetting | null,
  b: LevelRecipeSetting | null,
): boolean {
  return canonicalRecipeSetting(a) === canonicalRecipeSetting(b);
}

/** A new random world seed (uint32) from `random` (default Math.random). */
export function rerollSeed(random: () => number = Math.random): number {
  return Math.floor(random() * (MAX_LEVEL_RECIPE_SEED + 1)) >>> 0;
}
