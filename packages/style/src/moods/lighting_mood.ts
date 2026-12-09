/**
 * Lighting Moods (M21 contract §4.1, STY-14): named lighting sets of a Style Preset. A Mood holds
 * partial overrides of the light-related sections only ({@link MOOD_SECTIONS}); the preset's
 * `mood` names the active one, which is applied over the preset's own values (`expandMood`).
 *
 * @module
 */

import type { DeepPartial, Hex, ValidationProblem } from "@toyart/core";
import { styleErrors } from "../style_errors.ts";
import type { LightingStyle } from "../style_preset_sections/lighting.ts";
import type { PostStyle } from "../style_preset_sections/post.ts";
import type { ShaftStyle } from "../style_preset_sections/shafts.ts";
import type { FogStyle, SkyStyle } from "../style_preset_sections/sky_fog_parallax.ts";

/** A named lighting set: partial overrides of the light-related sections only. */
export interface LightingMood {
  /** What the Mood looks like (editor tooltip). */
  doc?: string;
  lighting?: DeepPartial<LightingStyle>;
  sky?: DeepPartial<SkyStyle>;
  fog?: DeepPartial<FogStyle>;
  shafts?: DeepPartial<ShaftStyle>;
  post?: { grade?: DeepPartial<PostStyle["grade"]>; bloom?: DeepPartial<PostStyle["bloom"]> };
  palette?: { sky?: Hex; horizon?: Hex; bounce?: Hex; shadowTint?: Hex; aoTint?: Hex };
}

/**
 * The sections a Mood may touch; anything else in a Mood fails validation with TAE4015. A dotted
 * entry allows only that member of its section (`post.grade`, `palette.sky`, ...).
 */
export const MOOD_SECTIONS: readonly string[] = Object.freeze([
  "lighting",
  "sky",
  "fog",
  "shafts",
  "post.grade",
  "post.bloom",
  "palette.sky",
  "palette.horizon",
  "palette.bounce",
  "palette.shadowTint",
  "palette.aoTint",
]);

/** Keys of a Mood that are not sections. */
const MOOD_META_KEYS: readonly string[] = ["doc"];

/**
 * Every Mood problem of a preset-shaped value (never throws): `moods` must be an object with at
 * least one Mood, `mood` must name one of them, and each Mood may only hold {@link MOOD_SECTIONS}.
 * Field values inside the sections are checked by the schema.
 */
export function moodProblems(preset: Readonly<Record<string, unknown>>): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  const moods = preset.moods;
  if (!isRecord(moods)) return problems; // the schema reports a missing or wrong `moods`
  const ids = Object.keys(moods);
  if (ids.length === 0) {
    problems.push({
      path: "moods",
      message: "A Style Preset needs at least one Lighting Mood.",
      expected: "at least one Mood",
      received: "{}",
    });
  }
  if (typeof preset.mood === "string" && !Object.hasOwn(moods, preset.mood)) {
    problems.push({
      path: "mood",
      message: `The active Mood must be a key of moods.`,
      expected: ids.map((id) => JSON.stringify(id)).join(" | ") || "a Mood id",
      received: JSON.stringify(preset.mood),
    });
  }
  for (const id of ids) {
    const mood = moods[id];
    if (isRecord(mood)) sectionProblems(`moods.${id}`, mood, problems);
  }
  return problems;
}

/**
 * Throws TAE4015 for the first Mood problem of `preset` (see {@link moodProblems}); a preset
 * without Mood problems passes.
 */
export function validateMoods(preset: Readonly<Record<string, unknown>>): void {
  const [problem] = moodProblems(preset);
  if (problem === undefined) return;
  const id = typeof preset.id === "string" ? preset.id : "(no id)";
  throw styleErrors.invalidLightingMood({
    preset: id,
    path: problem.path,
    reason: `${problem.message} (expected ${problem.expected}, got ${problem.received})`,
  });
}

function sectionProblems(
  base: string,
  mood: Readonly<Record<string, unknown>>,
  problems: ValidationProblem[],
): void {
  for (const [key, value] of Object.entries(mood)) {
    if (MOOD_META_KEYS.includes(key) || MOOD_SECTIONS.includes(key)) continue;
    const members = MOOD_SECTIONS.filter((section) => section.startsWith(`${key}.`));
    if (members.length === 0) {
      problems.push(notAllowed(`${base}.${key}`));
      continue;
    }
    if (!isRecord(value)) continue; // the schema reports the kind
    for (const member of Object.keys(value)) {
      if (!members.includes(`${key}.${member}`)) {
        problems.push(notAllowed(`${base}.${key}.${member}`));
      }
    }
  }
}

function notAllowed(path: string): ValidationProblem {
  return {
    path,
    message: "A Lighting Mood may only touch the light-related sections.",
    expected: MOOD_SECTIONS.join(", "),
    received: path,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
