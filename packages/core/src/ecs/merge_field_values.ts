/**
 * `mergeData`'s work (CORE-02): deep-merge a partial patch into existing data in place (automation
 * `set`, Level overrides).
 *
 * Internal module (the public entry point is `mergeData` in `field_values.ts`).
 *
 * @module
 */

import { createFieldValue } from "./create_field_values.ts";
import { cloneUnknown, isPlainObject } from "./field_value_helpers.ts";
import type { FieldDef, Fields } from "./schema.ts";

/** Merge `patch` into `target` in place; `undefined` patch values leave the target unchanged. */
export function mergeObject(
  fields: Fields,
  target: Record<string, unknown>,
  patch: unknown,
  skipKey: string | undefined,
): void {
  if (!isPlainObject(patch)) return;
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value === undefined || key === skipKey) continue;
    const def = fields[key];
    if (def === undefined) {
      target[key] = cloneUnknown(value);
      continue;
    }
    target[key] = mergeFieldValue(def, target[key], value);
  }
}

/** The merged value of one field (the same object when merged in place). */
function mergeFieldValue(def: FieldDef, current: unknown, patch: unknown): unknown {
  switch (def.kind) {
    case "vec2":
    case "vec3":
    case "quat":
      if (!isPlainObject(current) || !isPlainObject(patch)) return createFieldValue(def, patch);
      for (const key of Object.keys(patch)) {
        if (patch[key] !== undefined) current[key] = patch[key];
      }
      return current;
    case "object":
      if (!isPlainObject(current)) return createFieldValue(def, patch);
      mergeObject(def.fields, current, patch, undefined);
      return current;
    case "record":
      if (!isPlainObject(current) || !isPlainObject(patch)) return createFieldValue(def, patch);
      for (const key of Object.keys(patch)) {
        if (patch[key] === undefined) continue;
        current[key] = key in current
          ? mergeFieldValue(def.value, current[key], patch[key])
          : createFieldValue(def.value, patch[key]);
      }
      return current;
    case "variant": {
      if (!isPlainObject(current) || !isPlainObject(patch)) return createFieldValue(def, patch);
      const nextCase = patch[def.tag];
      if (nextCase !== undefined && nextCase !== current[def.tag]) {
        return createFieldValue(def, patch);
      }
      const caseName = current[def.tag];
      const caseFields = typeof caseName === "string" && Object.hasOwn(def.cases, caseName)
        ? def.cases[caseName]
        : undefined;
      if (caseFields === undefined) return createFieldValue(def, patch);
      mergeObject(caseFields, current, patch, def.tag);
      return current;
    }
    case "optional":
      return current === undefined
        ? createFieldValue(def.field, patch)
        : mergeFieldValue(def.field, current, patch);
    default:
      // Primitives, ranges and lists are replaced whole (DeepPartial keeps arrays atomic).
      return createFieldValue(def, patch);
  }
}
