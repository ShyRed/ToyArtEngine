/**
 * Resolving the active style: base preset plus overrides (STY-01).
 *
 * The merge walks `stylePresetFields`, so it knows what each value is:
 *
 * - objects merge field by field, and records (Palette Slots, materials, UI colors) key by key, so a
 *   slot missing in an override keeps the base value;
 * - arrays, ranges and other leaves are replaced (arrays are never merged item by item);
 * - a tagged union (`post.dof`) whose override names another case is replaced as a whole, because
 *   the old case's fields do not belong to the new one;
 * - keys the schema does not know are copied through, so validation reports them with a
 *   did-you-mean hint instead of silently dropping a typo.
 *
 * A string `palette` ("storybook/twilight") expands to that named palette before the merge
 * (STY-09; unknown ids throw TAE4006). The result is validated, so `resolveStyle` either returns a
 * valid preset or throws TAE4001.
 *
 * Lighting Moods (M21 §4.2): the base preset's active Mood is merged over it first, and an
 * override that sets `mood` brings the values of that Mood of the base preset under its own
 * fields (TAE4016 when the base preset has no such Mood).
 *
 * @module
 */

import { didYouMean, type FieldDef, type Fields } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { storybookPreset } from "./presets/storybook.ts";
import { styleErrors } from "./style_errors.ts";
import { stylePresetFields } from "./style_preset_schema.ts";
import type { StyleOverride, StylePalette, StylePreset, StylePresetId } from "./style_preset.ts";
import { SHIPPED_PALETTES } from "./presets/palettes.ts";
import { validateStylePreset } from "./validate_style_preset.ts";
import { expandMood } from "./moods/expand_mood.ts";

/** The shipped presets by id. */
const SHIPPED_PRESETS: Readonly<Record<StylePresetId, Readonly<StylePreset>>> = {
  diorama: dioramaPreset,
  storybook: storybookPreset,
};

/** The shipped preset with this id; unknown ids throw TAE4003. */
export function getStylePreset(id: StylePresetId): Readonly<StylePreset> {
  // Ids also arrive untyped (URL options, automation, JavaScript callers).
  if (!Object.hasOwn(SHIPPED_PRESETS, id)) {
    const known = Object.keys(SHIPPED_PRESETS);
    throw styleErrors.unknownStylePreset({ id: String(id), candidates: didYouMean(id, known) });
  }
  return SHIPPED_PRESETS[id];
}

/** Looks up a named palette by id (TAE4006 for unknown ids). */
export type PaletteLookup = (id: string) => Readonly<StylePalette>;

/** The shipped named palettes (SHIPPED_PALETTES); unknown ids throw TAE4006. */
export const shippedPaletteLookup: PaletteLookup = (id) => {
  if (Object.hasOwn(SHIPPED_PALETTES, id)) {
    return SHIPPED_PALETTES[id as keyof typeof SHIPPED_PALETTES];
  }
  throw styleErrors.unknownPalette({
    id: String(id),
    candidates: didYouMean(String(id), Object.keys(SHIPPED_PALETTES)),
  });
};

/** `override` with a string `palette` replaced by a copy of that named palette (else as is). */
export function expandPaletteOverride(
  override: Readonly<StyleOverride>,
  lookup: PaletteLookup = shippedPaletteLookup,
): StyleOverride {
  if (typeof override?.palette !== "string") return override as StyleOverride;
  return { ...override, palette: structuredClone(lookup(override.palette)) as StylePalette };
}

/**
 * Base preset plus overrides applied in order (deep merge; arrays replaced), validated (TAE4001).
 * A string palette id expands to the shipped palette of that id (STY-09; TAE4006 when unknown).
 */
export function resolveStyle(
  base: StylePresetId | StylePreset,
  overrides: readonly StyleOverride[] = [],
): StylePreset {
  return resolveStyleWith(base, overrides, shippedPaletteLookup);
}

/** {@link resolveStyle} with palette ids looked up in `lookup` (the registry of a World). */
export function resolveStyleWith(
  base: StylePresetId | StylePreset,
  overrides: readonly StyleOverride[],
  lookup: PaletteLookup,
): StylePreset {
  const start = typeof base === "string" ? getStylePreset(base) : base;
  if (!hasMoods(start)) return validateStylePreset(mergeStyleOverrides(base, overrides, lookup));
  // M21 §4.2: the base's active Mood first, then each override with its own Mood expanded.
  const expanded = overrides.map((override) =>
    isRecord(override) ? expandMood(override, [start]) : override
  );
  return validateStylePreset(mergeStyleOverrides(expandMood(start), expanded, lookup));
}

/**
 * Base preset plus overrides merged and validated **without** expanding Lighting Moods (internal:
 * the template of an encoded override already carries its expanded Mood).
 */
export function mergeAndValidateStyle(
  base: Readonly<StylePreset>,
  overrides: readonly StyleOverride[],
): StylePreset {
  return validateStylePreset(mergeStyleOverrides(base as StylePreset, overrides));
}

/** True for a preset-shaped value whose Mood can be expanded (a v3 preset). */
function hasMoods(value: unknown): value is StylePreset {
  return isRecord(value) && value.version === 4 && typeof value.id === "string" &&
    typeof value.mood === "string" && isRecord(value.moods);
}

/**
 * The merge of {@link resolveStyle} without validation (internal: the materialized preset of a
 * layer stack is a template, not a validated preset). Throws only for a non-object override and
 * an unknown palette id.
 */
export function mergeStyleOverrides(
  base: StylePresetId | StylePreset,
  overrides: readonly StyleOverride[],
  lookup: PaletteLookup = shippedPaletteLookup,
): unknown {
  const start = typeof base === "string" ? getStylePreset(base) : base;
  let resolved: unknown = structuredClone(start);
  for (const [index, override] of overrides.entries()) {
    if (!isRecord(override)) {
      const id = typeof start?.id === "string" ? start.id : "(no id)";
      throw styleErrors.invalidStylePreset({ id }, [{
        path: `overrides[${index}]`,
        message: "A style override must be an object.",
        expected: "object",
        received: override === null ? "null" : Array.isArray(override) ? "array" : typeof override,
      }]);
    }
    resolved = mergeObject(stylePresetFields, resolved, expandPaletteOverride(override, lookup));
  }
  return resolved;
}

/** Merges `patch` into a fresh copy of `base` along an object schema. */
function mergeObject(fields: Fields, base: unknown, patch: unknown): unknown {
  if (!isRecord(patch)) return patch === undefined ? base : clone(patch);
  if (!isRecord(base)) return clone(patch);
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const def = Object.hasOwn(fields, key) ? fields[key] : undefined;
    result[key] = def === undefined ? clone(value) : mergeValue(def, base[key], value);
  }
  return result;
}

/** Merges one patch value into one base value according to its field definition. */
function mergeValue(def: FieldDef, base: unknown, patch: unknown): unknown {
  switch (def.kind) {
    case "optional":
      return mergeValue(def.field, base, patch);
    case "object":
      return mergeObject(def.fields, base, patch);
    case "record": {
      if (!isRecord(patch) || !isRecord(base)) return clone(patch);
      const result: Record<string, unknown> = { ...base };
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) result[key] = mergeValue(def.value, base[key], value);
      }
      return result;
    }
    case "variant": {
      if (!isRecord(patch) || !isRecord(base)) return clone(patch);
      const tag = patch[def.tag] ?? base[def.tag];
      if (tag !== base[def.tag] || typeof tag !== "string" || !Object.hasOwn(def.cases, tag)) {
        return clone(patch);
      }
      // The tag itself is not a case field, so mergeObject copies it through unchanged.
      return mergeObject(def.cases[tag], base, patch);
    }
    default:
      // Leaves, lists, ranges and vectors are replaced as a whole.
      return clone(patch);
  }
}

function clone<T>(value: T): T {
  return typeof value === "object" && value !== null ? structuredClone(value) : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
