/**
 * Helpers shared by the schema-driven data operations (`field_values.ts` and its parts): cached
 * schema keys, value checks, readable value descriptions and the patterns of string fields.
 *
 * Internal module.
 *
 * @module
 */

import type { Fields } from "./schema.ts";

const fieldKeysCache = new WeakMap<object, readonly string[]>();

/** The declared keys of a schema, cached per schema object. */
export function keysOf(fields: Fields): readonly string[] {
  let keys = fieldKeysCache.get(fields);
  if (keys === undefined) {
    keys = Object.keys(fields);
    fieldKeysCache.set(fields, keys);
  }
  return keys;
}

/** True for `{...}` values (not null, not arrays). */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A short, readable description of a received value for validation messages. */
export function describe(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "string") {
    const text = JSON.stringify(value);
    return text.length > 42 ? `${text.slice(0, 40)}..."` : text;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `an array of length ${value.length}`;
  if (typeof value === "function") return "a function";
  if (typeof value === "object") return "an object";
  return typeof value;
}

/** "a.b" / "b" when the prefix is empty. */
export function join(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

/** Copy of a value the schema does not describe (unknown keys), so validation can still report it. */
export function cloneUnknown(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneUnknown);
  if (isPlainObject(value)) {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) copy[key] = cloneUnknown(value[key]);
    return copy;
  }
  return value;
}

export const VEC2_KEYS: readonly string[] = ["x", "y"];
export const VEC3_KEYS: readonly string[] = ["x", "y", "z"];
export const QUAT_KEYS: readonly string[] = ["x", "y", "z", "w"];

export const HEX_PATTERN = /^#[0-9A-Fa-f]{6}$/;
/** A Style Preset palette slot id: "felt-grass". */
export const SLOT_ID_PATTERN = /^[a-z][a-z0-9-]*$/;
/** Largest allowed distance of a quaternion's length from 1. */
export const QUAT_LENGTH_TOLERANCE = 1e-3;
