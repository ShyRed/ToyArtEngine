/**
 * `createData`'s work (CORE-02): full data from a partial init, schema defaults filling every
 * missing field. Allocates fresh objects (setup-time code).
 *
 * Internal module (the public entry point is `createData` in `field_values.ts`).
 *
 * @module
 */

import { assertNever, type FieldDef, type Fields } from "./schema.ts";
import {
  cloneUnknown,
  isPlainObject,
  keysOf,
  QUAT_KEYS,
  VEC2_KEYS,
  VEC3_KEYS,
} from "./field_value_helpers.ts";

/**
 * Object data from `init`, defaults filling every declared field. Keys of `init` the schema does not
 * declare are copied too, so validation reports them (`unknown field "sped"`). `skipKey` is a variant
 * tag key, which the caller writes itself.
 */
export function createObject(
  fields: Fields,
  init: unknown,
  skipKey: string | undefined,
): Record<string, unknown> | unknown {
  if (init !== undefined && !isPlainObject(init)) return init;
  const out: Record<string, unknown> = {};
  for (const key of keysOf(fields)) {
    const value = createFieldValue(fields[key], init === undefined ? undefined : init[key]);
    if (value !== undefined) out[key] = value;
  }
  if (init !== undefined) {
    for (const key of Object.keys(init)) {
      if (key === skipKey || Object.hasOwn(fields, key) || init[key] === undefined) continue;
      out[key] = cloneUnknown(init[key]);
    }
  }
  return out;
}

/** One field's value from a partial init. Values of the wrong shape are kept for validation to report. */
export function createFieldValue(def: FieldDef, init: unknown): unknown {
  switch (def.kind) {
    case "number":
    case "integer":
    case "boolean":
    case "string":
    case "enum":
    case "color":
    case "hex":
      return init === undefined ? def.default : init;
    case "literal":
      return init === undefined ? def.value : init;
    case "entity":
      return init === undefined ? null : init;
    case "tick":
      return init === undefined ? -1 : init;
    case "vec2":
      if (init === undefined) return { x: def.default.x, y: def.default.y };
      if (!isPlainObject(init)) return init;
      return {
        ...cloneExtra(init, VEC2_KEYS),
        x: init.x ?? def.default.x,
        y: init.y ?? def.default.y,
      };
    case "vec3":
      if (init === undefined) return { x: def.default.x, y: def.default.y, z: def.default.z };
      if (!isPlainObject(init)) return init;
      return {
        ...cloneExtra(init, VEC3_KEYS),
        x: init.x ?? def.default.x,
        y: init.y ?? def.default.y,
        z: init.z ?? def.default.z,
      };
    case "quat": {
      const d = def.default;
      if (init === undefined) return { x: d.x, y: d.y, z: d.z, w: d.w };
      if (!isPlainObject(init)) return init;
      return {
        ...cloneExtra(init, QUAT_KEYS),
        x: init.x ?? d.x,
        y: init.y ?? d.y,
        z: init.z ?? d.z,
        w: init.w ?? d.w,
      };
    }
    case "range":
      if (init === undefined) return [def.default[0], def.default[1]];
      return Array.isArray(init) ? [...init] : init;
    case "list": {
      const source = init === undefined ? def.default : init;
      if (!Array.isArray(source)) return source;
      return source.map((item) => createFieldValue(def.item, item));
    }
    case "object":
      return createObject(def.fields, init, undefined);
    case "record": {
      if (init !== undefined && !isPlainObject(init)) return init;
      const out: Record<string, unknown> = {};
      for (const key of def.keys ?? []) {
        out[key] = createFieldValue(def.value, init === undefined ? undefined : init[key]);
      }
      if (init !== undefined) {
        for (const key of Object.keys(init)) {
          if (Object.hasOwn(out, key) || init[key] === undefined) continue;
          out[key] = createFieldValue(def.value, init[key]);
        }
      }
      return out;
    }
    case "variant": {
      if (init !== undefined && !isPlainObject(init)) return init;
      const caseName = init === undefined || init[def.tag] === undefined
        ? def.default
        : init[def.tag];
      const caseFields = typeof caseName === "string" && Object.hasOwn(def.cases, caseName)
        ? def.cases[caseName]
        : undefined;
      if (caseFields === undefined) return cloneUnknown(init);
      const body = createObject(caseFields, init, def.tag) as Record<string, unknown>;
      return { [def.tag]: caseName, ...body };
    }
    case "optional":
      return init === undefined ? undefined : createFieldValue(def.field, init);
    default:
      return assertNever(def);
  }
}

/** Keys of `init` outside `known`, copied (they are invalid; validation reports them). */
function cloneExtra(
  init: Record<string, unknown>,
  known: readonly string[],
): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  for (const key of Object.keys(init)) {
    if (!known.includes(key)) extra[key] = cloneUnknown(init[key]);
  }
  return extra;
}
