/**
 * `equalsData` and `copyData`'s work (CORE-02): schema-driven deep equality and deep copy into an
 * existing object. Both are allocation-free (copy allocates only for list growth and missing nested
 * objects), so render and the editor may call them every Frame.
 *
 * Internal module (the public entry points are in `field_values.ts`).
 *
 * @module
 */

import { createFieldValue } from "./create_field_values.ts";
import { isPlainObject, keysOf } from "./field_value_helpers.ts";
import { assertNever, type FieldDef, type Fields } from "./schema.ts";

// ---------------------------------------------------------------------------------------------
// equals (allocation-free)

/** True when `a` and `b` hold equal values for every field of `fields` (keys outside the schema are ignored). */
export function equalsObject(
  fields: Fields,
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): boolean {
  const keys = keysOf(fields);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!equalsField(fields[key], a[key], b[key])) return false;
  }
  return true;
}

function sameNumber(a: unknown, b: unknown): boolean {
  return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

function equalsField(def: FieldDef, a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a === null || b === null) return false;
  switch (def.kind) {
    case "number":
    case "integer":
    case "tick":
      return sameNumber(a, b);
    case "boolean":
    case "string":
    case "enum":
    case "literal":
    case "color":
    case "hex":
    case "entity":
      return false; // a !== b above
    case "vec2": {
      const p = a as Record<string, number>;
      const q = b as Record<string, number>;
      return sameNumber(p.x, q.x) && sameNumber(p.y, q.y);
    }
    case "vec3": {
      const p = a as Record<string, number>;
      const q = b as Record<string, number>;
      return sameNumber(p.x, q.x) && sameNumber(p.y, q.y) && sameNumber(p.z, q.z);
    }
    case "quat": {
      const p = a as Record<string, number>;
      const q = b as Record<string, number>;
      return sameNumber(p.x, q.x) && sameNumber(p.y, q.y) && sameNumber(p.z, q.z) &&
        sameNumber(p.w, q.w);
    }
    case "range": {
      const p = a as readonly number[];
      const q = b as readonly number[];
      return sameNumber(p[0], q[0]) && sameNumber(p[1], q[1]);
    }
    case "list": {
      const p = a as readonly unknown[];
      const q = b as readonly unknown[];
      if (p.length !== q.length) return false;
      for (let i = 0; i < p.length; i++) {
        if (!equalsField(def.item, p[i], q[i])) return false;
      }
      return true;
    }
    case "object":
      return equalsObject(def.fields, a as Record<string, unknown>, b as Record<string, unknown>);
    case "record": {
      const p = a as Record<string, unknown>;
      const q = b as Record<string, unknown>;
      let count = 0;
      for (const key in p) {
        if (!Object.hasOwn(p, key)) continue;
        count++;
        if (!Object.hasOwn(q, key) || !equalsField(def.value, p[key], q[key])) return false;
      }
      for (const key in q) {
        if (Object.hasOwn(q, key)) count--;
      }
      return count === 0;
    }
    case "variant": {
      const p = a as Record<string, unknown>;
      const q = b as Record<string, unknown>;
      const caseName = p[def.tag];
      if (caseName !== q[def.tag] || typeof caseName !== "string") return false;
      if (!Object.hasOwn(def.cases, caseName)) return false;
      return equalsObject(def.cases[caseName], p, q);
    }
    case "optional":
      return equalsField(def.field, a, b);
    default:
      return assertNever(def);
  }
}

// ---------------------------------------------------------------------------------------------
// copy (allocation-free except for list growth and missing nested objects)

/** Copy every field of `fields` from `from` into `into`, reusing nested objects and lists; `skipKey` is a variant tag key. */
export function copyObject(
  fields: Fields,
  from: Record<string, unknown>,
  into: Record<string, unknown>,
  skipKey: string | undefined,
): void {
  const keys = keysOf(fields);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === skipKey) continue;
    const value = copyFieldValue(fields[key], from[key], into[key]);
    if (value === undefined) {
      if (Object.hasOwn(into, key)) delete into[key];
    } else if (into[key] !== value) {
      into[key] = value;
    }
  }
}

/** The copied value of one field; reuses `into` when it is an object of the right shape. */
function copyFieldValue(def: FieldDef, from: unknown, into: unknown): unknown {
  switch (def.kind) {
    case "number":
    case "integer":
    case "tick":
    case "boolean":
    case "string":
    case "enum":
    case "literal":
    case "color":
    case "hex":
    case "entity":
      return from;
    case "vec2":
    case "vec3":
    case "quat": {
      if (!isPlainObject(from)) return from;
      if (!isPlainObject(into)) return createFieldValue(def, from);
      into.x = from.x;
      into.y = from.y;
      if (def.kind !== "vec2") into.z = from.z;
      if (def.kind === "quat") into.w = from.w;
      return into;
    }
    case "range": {
      if (!Array.isArray(from)) return from;
      if (!Array.isArray(into)) return [from[0], from[1]];
      into[0] = from[0];
      into[1] = from[1];
      return into;
    }
    case "list": {
      if (!Array.isArray(from)) return from;
      const target = Array.isArray(into) ? into : [];
      if (target.length > from.length) target.length = from.length;
      for (let i = 0; i < from.length; i++) {
        const value = copyFieldValue(def.item, from[i], target[i]);
        if (i < target.length) target[i] = value;
        else target.push(value);
      }
      return target;
    }
    case "object": {
      if (!isPlainObject(from)) return from;
      if (!isPlainObject(into)) return createFieldValue(def, from);
      copyObject(def.fields, from, into, undefined);
      return into;
    }
    case "record": {
      if (!isPlainObject(from)) return from;
      if (!isPlainObject(into)) return createFieldValue(def, from);
      for (const key in into) {
        if (Object.hasOwn(into, key) && !Object.hasOwn(from, key)) delete into[key];
      }
      for (const key in from) {
        if (!Object.hasOwn(from, key)) continue;
        const value = copyFieldValue(def.value, from[key], into[key]);
        if (into[key] !== value) into[key] = value;
      }
      return into;
    }
    case "variant": {
      if (!isPlainObject(from)) return from;
      const caseName = from[def.tag];
      const caseFields = typeof caseName === "string" && Object.hasOwn(def.cases, caseName)
        ? def.cases[caseName]
        : undefined;
      if (!isPlainObject(into) || caseFields === undefined) return createFieldValue(def, from);
      if (into[def.tag] !== caseName) {
        for (const key in into) {
          if (Object.hasOwn(into, key) && key !== def.tag && !Object.hasOwn(caseFields, key)) {
            delete into[key];
          }
        }
        into[def.tag] = caseName;
      }
      copyObject(caseFields, from, into, def.tag);
      return into;
    }
    case "optional":
      return from === undefined ? undefined : copyFieldValue(def.field, from, into);
    default:
      return assertNever(def);
  }
}
