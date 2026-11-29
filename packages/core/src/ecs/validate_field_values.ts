/**
 * `validateData`'s work (CORE-02): every problem in a value, checked against its schema. Never throws.
 *
 * Internal module (the public entry point is `validateData` in `field_values.ts`).
 *
 * @module
 */

import { didYouMean, formatDidYouMean, quoteList } from "../errors/did_you_mean.ts";
import type { ValidationProblem } from "../errors/toyart_error.ts";
import {
  describe,
  HEX_PATTERN,
  isPlainObject,
  join,
  keysOf,
  QUAT_KEYS,
  QUAT_LENGTH_TOLERANCE,
  SLOT_ID_PATTERN,
  VEC2_KEYS,
  VEC3_KEYS,
} from "./field_value_helpers.ts";
import { assertNever, type FieldDef, type Fields } from "./schema.ts";
import { stringFormatProblem } from "./string_formats.ts";

/** Validate an object against `fields`; `skipKey` is a variant tag key validated by the caller. */
export function validateObject(
  fields: Fields,
  value: unknown,
  path: string,
  problems: ValidationProblem[],
  skipKey: string | undefined,
): void {
  if (!isPlainObject(value)) {
    problems.push({
      path,
      message: `expected an object, received ${describe(value)}`,
      expected: "object",
      received: describe(value),
    });
    return;
  }
  const keys = keysOf(fields);
  for (const key of keys) {
    validateField(fields[key], value[key], join(path, key), problems);
  }
  for (const key of Object.keys(value)) {
    if (key === skipKey || Object.hasOwn(fields, key)) continue;
    if (value[key] === undefined) continue;
    problems.push({
      path: join(path, key),
      message: `unknown field "${key}"${hintFor(key, keys)}`,
      expected: keys.length === 0 ? "no fields" : `one of ${quoteList(keys)}`,
      received: `"${key}"`,
    });
  }
}

/** " (did you mean "speed"?)" or "": the inline form validation problems use. */
function hintFor(name: string, candidates: readonly string[]): string {
  return formatDidYouMean(didYouMean(name, candidates), "inline");
}

function problem(
  problems: ValidationProblem[],
  path: string,
  expected: string,
  value: unknown,
  message?: string,
): void {
  const received = describe(value);
  problems.push({
    path,
    message: message ?? `expected ${expected}, received ${received}`,
    expected,
    received,
  });
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** min/max checks shared by number, integer and range. */
function checkBounds(
  value: number,
  min: number | undefined,
  max: number | undefined,
  path: string,
  problems: ValidationProblem[],
): void {
  if (min !== undefined && value < min) {
    problem(problems, path, `a value >= ${min}`, value, `${value} is below the minimum ${min}`);
  }
  if (max !== undefined && value > max) {
    problem(problems, path, `a value <= ${max}`, value, `${value} is above the maximum ${max}`);
  }
}

/** Validate one field value against its definition. */
export function validateField(
  def: FieldDef,
  value: unknown,
  path: string,
  problems: ValidationProblem[],
): void {
  switch (def.kind) {
    case "number":
      if (!isFiniteNumber(value)) return problem(problems, path, "a finite number", value);
      return checkBounds(value, def.min, def.max, path, problems);
    case "integer":
      if (typeof value !== "number" || !Number.isSafeInteger(value)) {
        return problem(problems, path, "a safe integer", value);
      }
      return checkBounds(value, def.min, def.max, path, problems);
    case "tick":
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < -1) {
        problem(problems, path, "a Tick number (a safe integer >= -1)", value);
      }
      return;
    case "boolean":
      if (typeof value !== "boolean") problem(problems, path, "a boolean", value);
      return;
    case "string":
      if (typeof value !== "string") return problem(problems, path, "a string", value);
      if (def.maxLength !== undefined && value.length > def.maxLength) {
        problem(
          problems,
          path,
          `a string of at most ${def.maxLength} characters`,
          value,
          `a string of length ${value.length} is longer than maxLength ${def.maxLength}`,
        );
      }
      if (def.format !== undefined) {
        const message = stringFormatProblem(def, value);
        if (message !== undefined) problem(problems, path, `a valid ${def.format}`, value, message);
      }
      return;
    case "enum":
      if (typeof value !== "string" || !def.values.includes(value)) {
        const hint = typeof value === "string" ? hintFor(value, def.values) : "";
        problem(
          problems,
          path,
          `one of ${quoteList(def.values)}`,
          value,
          `expected one of ${quoteList(def.values)}, received ${describe(value)}${hint}`,
        );
      }
      return;
    case "literal":
      if (value !== def.value) problem(problems, path, JSON.stringify(def.value), value);
      return;
    case "color":
      if (
        typeof value !== "string" || !(HEX_PATTERN.test(value) || SLOT_ID_PATTERN.test(value))
      ) {
        problem(problems, path, 'a palette slot id ("felt-grass") or "#RRGGBB"', value);
      }
      return;
    case "hex":
      if (typeof value !== "string" || !HEX_PATTERN.test(value)) {
        problem(problems, path, '"#RRGGBB"', value);
      }
      return;
    case "vec2":
      validateComponents(value, VEC2_KEYS, "{ x, y }", path, problems);
      return;
    case "vec3":
      validateComponents(value, VEC3_KEYS, "{ x, y, z }", path, problems);
      return;
    case "quat": {
      if (!validateComponents(value, QUAT_KEYS, "{ x, y, z, w }", path, problems)) return;
      const q = value as Record<string, number>;
      const length = Math.hypot(q.x, q.y, q.z, q.w);
      if (Math.abs(length - 1) > QUAT_LENGTH_TOLERANCE) {
        problem(
          problems,
          path,
          "a unit quaternion (length 1)",
          value,
          `not a unit quaternion (length ${length})`,
        );
      }
      return;
    }
    case "range": {
      if (
        !Array.isArray(value) || value.length !== 2 || !isFiniteNumber(value[0]) ||
        !isFiniteNumber(value[1])
      ) {
        return problem(problems, path, "[min, max] with two finite numbers", value);
      }
      const [low, high] = value as [number, number];
      if (low > high) {
        problem(
          problems,
          path,
          "[min, max] with min <= max",
          value,
          `range start ${low} is greater than its end ${high}`,
        );
      }
      checkBounds(low, def.min, def.max, `${path}[0]`, problems);
      checkBounds(high, def.min, def.max, `${path}[1]`, problems);
      return;
    }
    case "entity":
      if (
        value !== null && (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
      ) {
        problem(problems, path, "an EntityId (a positive safe integer) or null", value);
      }
      return;
    case "list":
      if (!Array.isArray(value)) return problem(problems, path, "an array", value);
      if (value.length > def.maxLength) {
        problem(
          problems,
          path,
          `at most ${def.maxLength} items`,
          value,
          `a list of ${value.length} items is longer than maxLength ${def.maxLength}`,
        );
      }
      for (let i = 0; i < value.length; i++) {
        validateField(def.item, value[i], `${path}[${i}]`, problems);
      }
      return;
    case "object":
      return validateObject(def.fields, value, path, problems, undefined);
    case "record": {
      if (!isPlainObject(value)) return problem(problems, path, "an object", value);
      const keys = def.keys;
      for (const key of Object.keys(value)) {
        if (keys !== undefined && !keys.includes(key)) {
          problems.push({
            path: join(path, key),
            message: `unexpected key "${key}"${hintFor(key, keys)}`,
            expected: `one of ${quoteList(keys)}`,
            received: `"${key}"`,
          });
          continue;
        }
        validateField(def.value, value[key], join(path, key), problems);
      }
      for (const key of keys ?? []) {
        if (!Object.hasOwn(value, key)) {
          problems.push({
            path: join(path, key),
            message: `missing key "${key}"`,
            expected: `key "${key}"`,
            received: "undefined",
          });
        }
      }
      return;
    }
    case "variant": {
      if (!isPlainObject(value)) return problem(problems, path, "an object", value);
      const caseNames = Object.keys(def.cases);
      const caseName = value[def.tag];
      if (typeof caseName !== "string" || !Object.hasOwn(def.cases, caseName)) {
        const hint = typeof caseName === "string" ? hintFor(caseName, caseNames) : "";
        problem(
          problems,
          join(path, def.tag),
          `one of ${quoteList(caseNames)}`,
          caseName,
          `expected one of ${quoteList(caseNames)}, received ${describe(caseName)}${hint}`,
        );
        return;
      }
      return validateObject(def.cases[caseName], value, path, problems, def.tag);
    }
    case "optional":
      if (value !== undefined) validateField(def.field, value, path, problems);
      return;
    default:
      return assertNever(def);
  }
}

/** Object with finite numeric `keys`; returns true when valid. */
function validateComponents(
  value: unknown,
  keys: readonly string[],
  shape: string,
  path: string,
  problems: ValidationProblem[],
): boolean {
  if (!isPlainObject(value)) {
    problem(problems, path, shape, value);
    return false;
  }
  let valid = true;
  for (const key of keys) {
    if (!isFiniteNumber(value[key])) {
      problem(problems, join(path, key), "a finite number", value[key]);
      valid = false;
    }
  }
  return valid;
}
