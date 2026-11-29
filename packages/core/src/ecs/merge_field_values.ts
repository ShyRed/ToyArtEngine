/**
 * `mergeData`'s work (CORE-02): deep-merge a partial patch into existing data in place (automation
 * `set`, Level overrides, Prefab patches).
 *
 * Keys come from data, so every lookup uses `Object.hasOwn` and every write creates an own property
 * (M04 D16). With `nullClearsOptional` a `null` on an `optional` field unsets it (M04 §4.2, patch
 * contexts: Prefab instances, `$overrides`, variant patches, `spawnPrefab` patches).
 *
 * Internal module (the public entry point is `mergeData` in `field_values.ts`).
 *
 * @module
 */

import { createFieldValue } from "./create_field_values.ts";
import { cloneUnknown, isPlainObject, setOwnValue } from "./field_value_helpers.ts";
import type { FieldDef, Fields } from "./schema.ts";

/** Options of `mergeData` (M04 §4.2). */
export interface MergeOptions {
  /** A field-level `null` on an `optional` field means "unset" (patch contexts). Default false. */
  readonly nullClearsOptional?: boolean;
}

const NO_OPTIONS: MergeOptions = {};

/** Merge `patch` into `target` in place; `undefined` patch values leave the target unchanged. */
export function mergeObject(
  fields: Fields,
  target: Record<string, unknown>,
  patch: unknown,
  skipKey: string | undefined,
  options: MergeOptions = NO_OPTIONS,
): void {
  if (!isPlainObject(patch)) return;
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value === undefined || key === skipKey) continue;
    const def = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (def === undefined) {
      setOwnValue(target, key, cloneUnknown(value));
      continue;
    }
    if (value === null && def.kind === "optional" && options.nullClearsOptional === true) {
      delete target[key];
      continue;
    }
    setOwnValue(target, key, mergeFieldValue(def, ownValueOf(target, key), value, options));
  }
}

/** `target[key]` for an own property only. */
function ownValueOf(target: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(target, key) ? target[key] : undefined;
}

/** The merged value of one field (the same object when merged in place). */
function mergeFieldValue(
  def: FieldDef,
  current: unknown,
  patch: unknown,
  options: MergeOptions,
): unknown {
  switch (def.kind) {
    case "vec2":
    case "vec3":
    case "quat":
      if (!isPlainObject(current) || !isPlainObject(patch)) return createFieldValue(def, patch);
      for (const key of Object.keys(patch)) {
        if (patch[key] !== undefined) setOwnValue(current, key, patch[key]);
      }
      return current;
    case "object":
      if (!isPlainObject(current)) return createFieldValue(def, patch);
      mergeObject(def.fields, current, patch, undefined, options);
      return current;
    case "record":
      if (!isPlainObject(current) || !isPlainObject(patch)) return createFieldValue(def, patch);
      for (const key of Object.keys(patch)) {
        const value = patch[key];
        if (value === undefined) continue;
        if (
          value === null && def.value.kind === "optional" && options.nullClearsOptional === true
        ) {
          delete current[key];
          continue;
        }
        setOwnValue(
          current,
          key,
          Object.hasOwn(current, key)
            ? mergeFieldValue(def.value, current[key], value, options)
            : createFieldValue(def.value, value),
        );
      }
      return current;
    case "variant": {
      if (!isPlainObject(current) || !isPlainObject(patch)) return createFieldValue(def, patch);
      const nextCase = Object.hasOwn(patch, def.tag) ? patch[def.tag] : undefined;
      if (nextCase !== undefined && nextCase !== current[def.tag]) {
        return createFieldValue(def, patch);
      }
      const caseName = current[def.tag];
      const caseFields = typeof caseName === "string" && Object.hasOwn(def.cases, caseName)
        ? def.cases[caseName]
        : undefined;
      if (caseFields === undefined) return createFieldValue(def, patch);
      mergeObject(caseFields, current, patch, def.tag, options);
      return current;
    }
    case "optional":
      return current === undefined
        ? createFieldValue(def.field, patch)
        : mergeFieldValue(def.field, current, patch, options);
    default:
      // Primitives, ranges and lists are replaced whole (DeepPartial keeps arrays atomic).
      return createFieldValue(def, patch);
  }
}
