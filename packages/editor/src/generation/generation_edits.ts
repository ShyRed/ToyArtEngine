/**
 * The edits of the Generation section (M12 §14): each one computes the next Level Recipe setting,
 * and {@link generationCommand} turns it into one `setLevelSettingsCommand` (undoable, saved with
 * the Level as usual).
 *
 * @module
 */

import type { CommandFactories } from "../save/content_tools.ts";
import type { EditorCommandLike } from "../save/seams.ts";
import {
  type LevelRecipeSetting,
  MAX_LEVEL_RECIPE_SEED,
  recipeSettingsPatch,
  rerollSeed,
} from "./level_recipe_setting.ts";

/** The command that stores `setting` as the Level's `settings.recipe` (null removes it). */
export function generationCommand(
  factories: Pick<CommandFactories, "setLevelSettingsCommand">,
  setting: LevelRecipeSetting | null,
): EditorCommandLike {
  return factories.setLevelSettingsCommand(recipeSettingsPatch(setting));
}

/**
 * The setting after picking Recipe `name` ("" = None). A different Recipe drops the overrides (their
 * keys name the old Recipe's steps) and keeps the seed; the first Recipe gets a random seed.
 */
export function selectRecipe(
  current: LevelRecipeSetting | null,
  name: string,
  random: () => number = Math.random,
): LevelRecipeSetting | null {
  if (name === "") return null;
  if (current?.name === name) return current;
  return { name, seed: current?.seed ?? rerollSeed(random), overrides: {} };
}

/** The setting with world seed `seed`, or null when `seed` is not an integer 0..4294967295. */
export function withSeed(current: LevelRecipeSetting, seed: number): LevelRecipeSetting | null {
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_LEVEL_RECIPE_SEED) return null;
  return { ...current, seed };
}

/** The setting with a new random seed. */
export function withRerolledSeed(
  current: LevelRecipeSetting,
  random: () => number = Math.random,
): LevelRecipeSetting {
  return { ...current, seed: rerollSeed(random) };
}

/** A number typed into a row, clamped to its bounds and rounded for integers; null if not a number. */
export function rowNumber(
  row: { readonly min?: number; readonly max?: number; readonly integer?: boolean },
  text: string,
): number | null {
  const parsed = Number(text);
  if (text.trim() === "" || !Number.isFinite(parsed)) return null;
  let value = row.integer === true ? Math.round(parsed) : parsed;
  if (row.min !== undefined && value < row.min) value = row.min;
  if (row.max !== undefined && value > row.max) value = row.max;
  return value;
}
