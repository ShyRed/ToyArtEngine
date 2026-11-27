/**
 * Resolving the active style: base preset plus overrides (STY-01).
 *
 * The merge walks `stylePresetFields`, so it knows what each value is:
 *
 * - objects merge field by field, and records (palette slots, materials, UI colors) key by key, so a
 *   slot missing in an override keeps the base value;
 * - arrays, ranges and other leaves are replaced (arrays are never merged item by item);
 * - a tagged union (`post.dof`) whose override names another case is replaced as a whole, because
 *   the old case's fields do not belong to the new one;
 * - keys the schema does not know are copied through, so validation reports them with a
 *   did-you-mean hint instead of silently dropping a typo.
 *
 * The result is validated, so `resolveStyle` either returns a valid preset or throws TAE4001.
 *
 * @module
 */

import { didYouMean, type FieldDef, type Fields } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { styleErrors } from "./style_errors.ts";
import { stylePresetFields } from "./style_preset_schema.ts";
import type { StyleOverride, StylePreset, StylePresetId } from "./style_preset.ts";
import { validateStylePreset } from "./validate_style_preset.ts";

/** The shipped presets by id. */
const SHIPPED_PRESETS: Readonly<Record<StylePresetId, Readonly<StylePreset>>> = {
  diorama: dioramaPreset,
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

/** Base preset plus overrides applied in order (deep merge; arrays replaced). A string palette id throws TAE4004 in M01. */
export function resolveStyle(
  base: StylePresetId | StylePreset,
  overrides: readonly StyleOverride[] = [],
): StylePreset {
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
    if (typeof override.palette === "string") {
      throw styleErrors.unsupportedStyleOverride({ palette: override.palette });
    }
    resolved = mergeObject(stylePresetFields, resolved, override);
  }
  return validateStylePreset(resolved);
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
