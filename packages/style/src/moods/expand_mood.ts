/**
 * Expanding a Lighting Mood (M21 contract §4.2): a style contributor becomes the concrete values
 * its Mood stands for, before it is blended.
 *
 * - A preset contributor: `preset.moods[preset.mood]` merged over the preset.
 * - An override (Style Layer, Style Zone, Level override) that sets `mood`: the Mood's sections
 *   from the first base preset that defines that Mood id, with the override's own fields merged
 *   over them (own fields win). TAE4016 when no base preset defines it.
 * - An override without `mood` is returned as it is.
 *
 * The resolution order of the base presets (the heaviest contributor first) is the caller's.
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { mergeStyleOverrides } from "../resolve_style.ts";
import { styleErrors } from "../style_errors.ts";
import type { StyleOverride, StylePreset } from "../style_preset.ts";
import type { LightingMood } from "./lighting_mood.ts";

/**
 * The concrete values of `contributor`'s Mood (see the module doc). Pure: never mutates its
 * arguments. `basePresets` are the presets an override takes its Mood from, heaviest first; a
 * preset contributor ignores them.
 */
export function expandMood(contributor: Readonly<StylePreset>): StylePreset;
export function expandMood(
  contributor: Readonly<StyleOverride>,
  basePresets: readonly Readonly<StylePreset>[],
): StyleOverride;
export function expandMood(
  contributor: Readonly<StylePreset> | Readonly<StyleOverride>,
  basePresets: readonly Readonly<StylePreset>[] = [],
): StylePreset | StyleOverride {
  if (isPreset(contributor)) {
    const mood = contributor.moods[contributor.mood];
    if (mood === undefined) return structuredClone(contributor) as StylePreset;
    return mergeStyleOverrides(contributor as StylePreset, [moodOverride(mood)]) as StylePreset;
  }
  const id = contributor.mood;
  if (typeof id !== "string") return contributor as StyleOverride;
  const base = basePresets.find((preset) => Object.hasOwn(preset.moods, id));
  if (base === undefined) {
    const known = [...new Set(basePresets.flatMap((preset) => Object.keys(preset.moods)))];
    throw styleErrors.unknownLightingMood({
      mood: id,
      site: "A style override",
      candidates: didYouMean(id, known),
    });
  }
  const values = moodOverride(base.moods[id]!);
  return mergeStyleOverrides(values as StylePreset, [
    contributor as StyleOverride,
  ]) as StyleOverride;
}

/** The Mood as a style override (its `doc` dropped). */
function moodOverride(mood: Readonly<LightingMood>): StyleOverride {
  const { doc: _doc, ...sections } = mood;
  return structuredClone(sections) as StyleOverride;
}

function isPreset(value: Readonly<StylePreset> | Readonly<StyleOverride>): value is StylePreset {
  const candidate = value as Partial<StylePreset>;
  return typeof candidate.mood === "string" && typeof candidate.moods === "object" &&
    candidate.moods !== null && typeof candidate.id === "string" && candidate.version === 3;
}
