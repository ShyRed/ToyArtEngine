/**
 * The encode half of the document codec (M04 §4.5): Component data -> document form through the
 * schema. Internal module; the public entry point is `encodeComponentData` in `document_codec.ts`.
 *
 * @module
 */

import type { ValidationProblem } from "../errors/toyart_error.ts";
import type { EntityId } from "./entity.ts";
import { isPlainObject, join, keysOf, setOwnValue } from "./field_value_helpers.ts";
import { assertNever, type FieldDef, type Fields } from "./schema.ts";

/** Everything one encode walk needs. */
export interface EncodeState {
  readonly refOf: (entity: EntityId) => string | null;
  readonly problems: ValidationProblem[];
  /** Omit values equal to their default. */
  readonly compact: boolean;
  /** Drop `runtime` fields (the "authored" purpose). */
  readonly skipRuntime: boolean;
  /** When set, -0 is written as 0 and its path appended here ("save", "dump"). */
  readonly negativeZeroPaths: string[] | undefined;
  /** When set, non-finite numbers are written as strings and their paths appended here ("dump"). */
  readonly nonFinitePaths: string[] | undefined;
}

/** Marker for "leave this value out" (compact mode, absent optional fields). */
const OMIT: unique symbol = Symbol("omit");
type Encoded = unknown | typeof OMIT;

/** Encode the fields of one object (a Component, a nested object or a variant case). */
export function encodeFields(
  fields: Fields,
  data: Record<string, unknown>,
  path: string,
  state: EncodeState,
  skipKey: string | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keysOf(fields)) {
    if (key === skipKey) continue;
    const def = fields[key];
    if (state.skipRuntime && def.runtime === true) continue;
    if (!Object.hasOwn(data, key) || data[key] === undefined) continue;
    const encoded = encodeField(def, data[key], join(path, key), state, true);
    if (encoded !== OMIT) setOwnValue(out, key, encoded);
  }
  return out;
}

/** True when `value` is the default `fallback` for omission purposes (-0 differs only where recorded). */
function isDefaultPrimitive(value: unknown, fallback: unknown, state: EncodeState): boolean {
  return state.negativeZeroPaths === undefined ? value === fallback : Object.is(value, fallback);
}

/**
 * Encode one value. `omittable` is false for list items, record entries and present optional
 * values: those are always written (objects as {} when every field is default).
 */
function encodeField(
  def: FieldDef,
  value: unknown,
  path: string,
  state: EncodeState,
  omittable: boolean,
): Encoded {
  const compact = state.compact && omittable;
  switch (def.kind) {
    case "number":
    case "integer":
      if (compact && isDefaultPrimitive(value, def.default, state)) return OMIT;
      return encodeNumber(value, path, state);
    case "tick":
      if (compact && value === -1) return OMIT;
      return encodeNumber(value, path, state);
    case "boolean":
    case "string":
    case "enum":
    case "color":
    case "hex":
      return compact && value === def.default ? OMIT : value;
    case "literal":
      return compact && value === def.value ? OMIT : value;
    case "entity": {
      const ref = value === null || value === undefined ? null : state.refOf(value as EntityId);
      return compact && ref === null ? OMIT : ref;
    }
    case "vec2":
    case "vec3":
    case "quat":
      return encodeVector(def, value, path, state, compact);
    case "range": {
      if (!Array.isArray(value)) return value;
      if (
        compact && isDefaultPrimitive(value[0], def.default[0], state) &&
        isDefaultPrimitive(value[1], def.default[1], state)
      ) return OMIT;
      return [
        encodeNumber(value[0], `${path}[0]`, state),
        encodeNumber(value[1], `${path}[1]`, state),
      ];
    }
    case "list": {
      if (!Array.isArray(value)) return value;
      if (compact && value.length === 0 && def.default.length === 0) return OMIT;
      const items = value.map((item, i) =>
        encodeField(def.item, item, `${path}[${i}]`, state, false)
      );
      if (compact && sameJson(items, encodeDefaultList(def, state))) return OMIT;
      return items;
    }
    case "object": {
      if (!isPlainObject(value)) return value;
      const encoded = encodeFields(def.fields, value, path, state, undefined);
      return compact && Object.keys(encoded).length === 0 ? OMIT : encoded;
    }
    case "record":
      return encodeRecord(def.value, def.keys, value, path, state, compact);
    case "variant": {
      if (!isPlainObject(value)) return value;
      const caseName = value[def.tag];
      if (typeof caseName !== "string" || !Object.hasOwn(def.cases, caseName)) return value;
      const body = encodeFields(def.cases[caseName], value, path, state, def.tag);
      if (compact && caseName === def.default && Object.keys(body).length === 0) return OMIT;
      const out: Record<string, unknown> = {};
      setOwnValue(out, def.tag, caseName);
      for (const key of Object.keys(body)) setOwnValue(out, key, body[key]);
      return out;
    }
    case "optional":
      return value === undefined ? OMIT : encodeField(def.field, value, path, state, false);
    default:
      return assertNever(def);
  }
}

/** A finite number as is, -0 as 0 (path recorded when asked), non-finite as a string or a problem. */
function encodeNumber(value: unknown, path: string, state: EncodeState): unknown {
  if (typeof value !== "number") return value;
  if (!Number.isFinite(value)) {
    const spelled = Number.isNaN(value) ? "NaN" : value > 0 ? "Infinity" : "-Infinity";
    if (state.nonFinitePaths !== undefined) {
      state.nonFinitePaths.push(path);
      return spelled;
    }
    state.problems.push({
      path,
      message: `TAE7208: ${spelled} is not a JSON number`,
      expected: "a finite number",
      received: spelled,
    });
    return null;
  }
  if (Object.is(value, -0)) {
    state.negativeZeroPaths?.push(path);
    return 0;
  }
  return value;
}

const VECTOR_KEYS = {
  vec2: ["x", "y"],
  vec3: ["x", "y", "z"],
  quat: ["x", "y", "z", "w"],
} as const;

/** Vectors are written whole (every component), or omitted when equal to the default in compact mode. */
function encodeVector(
  def: Extract<FieldDef, { kind: "vec2" | "vec3" | "quat" }>,
  value: unknown,
  path: string,
  state: EncodeState,
  compact: boolean,
): Encoded {
  if (!isPlainObject(value)) return value;
  const keys = VECTOR_KEYS[def.kind];
  const fallback = def.default as unknown as Record<string, number>;
  if (compact && keys.every((key) => isDefaultPrimitive(value[key], fallback[key], state))) {
    return OMIT;
  }
  const out: Record<string, unknown> = {};
  for (const key of keys) out[key] = encodeNumber(value[key], `${path}.${key}`, state);
  return out;
}

/** Records: omitted only when every entry is default (keyed) or the record is empty (open). */
function encodeRecord(
  valueDef: FieldDef,
  keys: readonly string[] | undefined,
  value: unknown,
  path: string,
  state: EncodeState,
  compact: boolean,
): Encoded {
  if (!isPlainObject(value)) return value;
  const entries = Object.keys(value).filter((key) => value[key] !== undefined);
  if (compact && entries.length === 0) return OMIT;
  if (compact && keys !== undefined) {
    // Probe without recording paths: an all-default keyed record is left out.
    const probe: EncodeState = { ...state, negativeZeroPaths: undefined, problems: [] };
    const allDefault = entries.every((key) =>
      encodeField(valueDef, value[key], join(path, key), probe, true) === OMIT
    );
    if (allDefault && state.negativeZeroPaths === undefined) return OMIT;
  }
  const out: Record<string, unknown> = {};
  for (const key of entries) {
    setOwnValue(out, key, encodeField(valueDef, value[key], join(path, key), state, false));
  }
  return out;
}

/** The encoded form of a list field's default (compared against the encoded value). */
function encodeDefaultList(
  def: Extract<FieldDef, { kind: "list" }>,
  state: EncodeState,
): unknown[] {
  const probe: EncodeState = {
    ...state,
    negativeZeroPaths: undefined,
    nonFinitePaths: undefined,
    problems: [],
  };
  return def.default.map((item, i) => encodeField(def.item, item, `[${i}]`, probe, false));
}

/** Structural equality of two encoded JSON values. */
function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
