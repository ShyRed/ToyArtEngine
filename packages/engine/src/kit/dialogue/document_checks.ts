/**
 * Small structural checks shared by the kit's Data Document formats (dialogue, worldTransformation):
 * each pushes a {@link ValidationProblem} with the JSON path and returns whether the value passed.
 *
 * Internal; not part of the public API.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { isFlagName } from "../flags/flag_names.ts";

/** A JSON object. */
export type JsonRecord = Record<string, unknown>;

/** A Stable ID of one segment (node, choice and stage ids). */
export const DOCUMENT_ENTRY_ID_PATTERN: RegExp = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A String Table key: dotted segments without spaces, at most 128 characters. */
export const STRING_KEY_PATTERN: RegExp = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;

/** True for a plain object (not null, not an array). */
export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Pushes a problem at `path`. */
export function problemAt(problems: ValidationProblem[], path: string, message: string): void {
  problems.push({ path, message });
}

/** Reports keys of `value` not in `allowed`. */
export function checkKeys(
  value: JsonRecord,
  allowed: readonly string[],
  path: string,
  problems: ValidationProblem[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      problemAt(problems, join(path, key), `unknown key "${key}" (allowed: ${allowed.join(", ")})`);
    }
  }
}

/** Checks an object; false (with a problem) when it is not one. */
export function checkRecord(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
): value is JsonRecord {
  if (isRecord(value)) return true;
  problemAt(problems, path, "expected an object");
  return false;
}

/** Checks an array of at most `max` items (and at least `min`). */
export function checkList(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
  max: number,
  min = 0,
): value is unknown[] {
  if (!Array.isArray(value)) {
    problemAt(problems, path, "expected a list");
    return false;
  }
  if (value.length < min || value.length > max) {
    problemAt(problems, path, `expected ${min} to ${max} items, found ${value.length}`);
    return false;
  }
  return true;
}

/** Checks a string against `pattern` and `maxLength`. */
export function checkPattern(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
  pattern: RegExp,
  what: string,
  maxLength = 128,
): value is string {
  if (typeof value === "string" && value.length <= maxLength && pattern.test(value)) return true;
  problemAt(problems, path, `expected ${what}`);
  return false;
}

/** Checks a Flag name (FLAG_NAME_PATTERN, at most 64 characters). */
export function checkFlagName(value: unknown, path: string, problems: ValidationProblem[]) {
  if (isFlagName(value)) return true;
  problemAt(problems, path, "expected a Flag name (camelCase segments joined by dots)");
  return false;
}

/** Checks a finite number in [min, max] (integers only when `integer`). */
export function checkNumber(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
  min: number,
  max: number,
  integer = false,
): value is number {
  if (
    typeof value === "number" && Number.isFinite(value) && value >= min && value <= max &&
    (!integer || Number.isInteger(value))
  ) return true;
  problemAt(problems, path, `expected ${integer ? "an integer" : "a number"} in [${min}, ${max}]`);
  return false;
}

/** Checks one of `options`. */
export function checkEnum(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
  options: readonly string[],
): value is string {
  if (typeof value === "string" && options.includes(value)) return true;
  problemAt(problems, path, `expected one of ${options.join(", ")}`);
  return false;
}

/** `path.key`, or `key` at the root. */
export function join(path: string, key: string | number): string {
  if (typeof key === "number") return `${path}[${key}]`;
  return path === "" ? key : `${path}.${key}`;
}
