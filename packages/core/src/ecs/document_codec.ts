/**
 * The document codec (M04 §4.5, WLD-04): one schema walk turns Component data into document form
 * and back, per serialization purpose. References become strings in documents (Stable IDs, "~<n>"
 * local references or null) and are patched back to EntityIds by the spawner.
 *
 * Core cannot raise the document error codes of `@toyart/assets`, so problems for them carry the
 * code at the start of their message ("TAE7208: ..."); the document layer throws.
 *
 * @module
 */

import type { ValidationProblem } from "../errors/toyart_error.ts";
import type { RegisteredComponent } from "../schedule/registry.ts";
import type { ComponentDefinition } from "./component.ts";
import { decodeFields } from "./document_decode.ts";
import { encodeFields, type EncodeState } from "./document_encode.ts";
import type { EntityId } from "./entity.ts";
import { createData, validateData } from "./field_values.ts";
import { isPlainObject, keysOf } from "./field_value_helpers.ts";
import { assertNever, type FieldDef, type Fields } from "./schema.ts";

/** Why data is being written: decides which Components and fields are included and whether defaults are omitted. */
export type DocumentPurpose = "authored" | "save" | "dump";

/** Options of {@link encodeComponentData}. */
export interface EncodeComponentOptions {
  readonly purpose: DocumentPurpose;
  /** Omit fields equal to their default. Default: true for "authored", false otherwise. */
  readonly compact?: boolean;
  /** Reference string for an Entity field value (EntityId -> Stable ID, "~<n>" or null). */
  refOf(entity: EntityId): string | null;
  /**
   * Purpose "dump" only: when given, non-finite numbers are written as "NaN"/"Infinity"/"-Infinity"
   * and their paths appended here instead of pushing TAE7208 (§5.5). Ignored for other purposes.
   */
  readonly nonFinitePaths?: string[];
  /** Purposes "save" and "dump": paths of -0 values (written as 0) are appended here; loading restores -0. */
  readonly negativeZeroPaths?: string[];
}

/**
 * Component data -> document form: entity fields become reference strings, runtime fields are dropped
 * for "authored", `-0` -> 0 (path recorded when negativeZeroPaths is given), optional fields that are
 * undefined are omitted, compact omits defaults (objects whose every field is default collapse to {}
 * and are then omitted inside a parent object; a whole Component that is all-default is written as
 * {}). Pushes TAE7208 for non-finite numbers (except as described for nonFinitePaths).
 *
 * Present optional fields are always written (an all-default optional object as {}), list items
 * are never omitted, and a written variant always carries its tag.
 */
export function encodeComponentData(
  def: ComponentDefinition | RegisteredComponent,
  data: unknown,
  options: EncodeComponentOptions,
  problems: ValidationProblem[],
  path?: string,
): Record<string, unknown> {
  if (!isPlainObject(data)) {
    problems.push({
      path: path ?? "",
      message: `"${def.name}" data must be an object`,
      expected: "an object",
      received: data === null ? "null" : typeof data,
    });
    return {};
  }
  const authored = options.purpose === "authored";
  const state: EncodeState = {
    refOf: options.refOf,
    problems,
    compact: options.compact ?? authored,
    skipRuntime: authored,
    negativeZeroPaths: authored ? undefined : options.negativeZeroPaths,
    nonFinitePaths: options.purpose === "dump" ? options.nonFinitePaths : undefined,
  };
  return encodeFields(def.fields, data, path ?? "", state, undefined);
}

/** Options of {@link decodeComponentData}. */
export interface DecodeComponentOptions {
  readonly purpose: DocumentPurpose;
  /** Called for every non-null reference string; the decoded data holds null there until patched. */
  onRef(fieldPath: readonly (string | number)[], ref: string): void;
}

/**
 * Document form -> full Component data: createData(fields, value) default-fills missing fields,
 * entity fields become null (reported through onRef), unknown keys and runtime fields in an
 * "authored" document are problems (TAE1003 path). Every other schema problem of the result is
 * pushed too (validateData with `path`).
 */
export function decodeComponentData(
  def: ComponentDefinition | RegisteredComponent,
  value: unknown,
  options: DecodeComponentOptions,
  problems: ValidationProblem[],
  path?: string,
): Record<string, unknown> {
  const at = path ?? "";
  if (!isPlainObject(value)) {
    problems.push({
      path: at,
      message: `expected an object of "${def.name}" data`,
      expected: "an object",
      received: value === null ? "null" : Array.isArray(value) ? "an array" : typeof value,
    });
    return createData(def.fields) as Record<string, unknown>;
  }
  const prepared = decodeFields(def.fields, value, [], at, {
    onRef: options.onRef,
    problems,
    rejectRuntime: options.purpose === "authored",
  }, undefined);
  const data = createData(def.fields, prepared as never) as Record<string, unknown>;
  for (const problem of validateData(def.fields, data, at)) problems.push(problem);
  return data;
}

/** Writes `entity` at a field path reported by onRef (lists and nested objects included). */
export function setFieldAtPath(
  data: Record<string, unknown>,
  fieldPath: readonly (string | number)[],
  value: EntityId | null,
): void {
  if (fieldPath.length === 0) return;
  let target: Record<string | number, unknown> = data;
  for (let i = 0; i < fieldPath.length - 1; i++) {
    const key = fieldPath[i];
    const next = Object.hasOwn(target, key) ? target[key] : undefined;
    if (typeof next !== "object" || next === null) return;
    target = next as Record<string | number, unknown>;
  }
  target[fieldPath[fieldPath.length - 1]] = value;
}

/**
 * Adds `deltaTicks` to every `tick` field value >= 0 of full Component data (lists and nested
 * objects included); -1 ("none") stays. A Tick that would fall below 0 (data from a later dump
 * loaded into an earlier World) becomes 0, the earliest Tick, so it never turns into "none" or an
 * invalid Tick number.
 */
export function rebaseTickFields(
  def: ComponentDefinition | RegisteredComponent,
  data: Record<string, unknown>,
  deltaTicks: number,
): void {
  if (deltaTicks === 0) return;
  rebaseObject(def.fields, data, deltaTicks, undefined);
}

function rebaseObject(
  fields: Fields,
  data: Record<string, unknown>,
  delta: number,
  skipKey: string | undefined,
): void {
  for (const key of keysOf(fields)) {
    if (key === skipKey || !Object.hasOwn(data, key)) continue;
    const rebased = rebaseValue(fields[key], data[key], delta);
    if (rebased !== data[key]) data[key] = rebased;
  }
}

/** The rebased value of one field (containers are rebased in place and returned as they are). */
function rebaseValue(def: FieldDef, value: unknown, delta: number): unknown {
  switch (def.kind) {
    case "tick":
      return typeof value === "number" && value >= 0 ? Math.max(0, value + delta) : value;
    case "list":
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) value[i] = rebaseValue(def.item, value[i], delta);
      }
      return value;
    case "object":
      if (isPlainObject(value)) rebaseObject(def.fields, value, delta, undefined);
      return value;
    case "record":
      if (isPlainObject(value)) {
        for (const key of Object.keys(value)) {
          value[key] = rebaseValue(def.value, value[key], delta);
        }
      }
      return value;
    case "variant": {
      if (!isPlainObject(value)) return value;
      const caseName = value[def.tag];
      if (typeof caseName === "string" && Object.hasOwn(def.cases, caseName)) {
        rebaseObject(def.cases[caseName], value, delta, def.tag);
      }
      return value;
    }
    case "optional":
      return value === undefined ? value : rebaseValue(def.field, value, delta);
    case "number":
    case "integer":
    case "boolean":
    case "string":
    case "enum":
    case "literal":
    case "color":
    case "hex":
    case "vec2":
    case "vec3":
    case "quat":
    case "range":
    case "entity":
      return value;
    default:
      return assertNever(def);
  }
}
