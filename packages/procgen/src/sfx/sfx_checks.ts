/**
 * Small checking helpers of SFX Preset validation (internal): a problem list with paths and the
 * number, range, enum and key checks the preset and layer checks share.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";

/** Collects every problem of one validation, with the path of each bad value. */
export class ProblemList {
  /** The problems so far, in the order they were found. */
  readonly problems: ValidationProblem[] = [];

  /** Records that the value at `path` is wrong for `message`. */
  add(path: string, message: string): void {
    this.problems.push({ path, message });
  }
}

/** True for a plain object (not null, not an array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Joins a path and a key: `join("layers[0]", "envelope")` → `"layers[0].envelope"`. */
export function join(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

/** Reports every key of `record` not in `allowed`. */
export function checkKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  problems: ProblemList,
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      problems.add(join(path, key), `unknown field (allowed: ${allowed.join(", ")})`);
    }
  }
}

/** Options of {@link checkNumber}. */
export interface NumberRule {
  readonly min: number;
  readonly max: number;
  /** The minimum itself is not allowed (a positive number). */
  readonly exclusiveMin?: boolean;
  readonly integer?: boolean;
  /** Undefined is allowed (an optional field). */
  readonly optional?: boolean;
}

/** Checks a finite number within the rule; returns whether it passed. */
export function checkNumber(
  value: unknown,
  path: string,
  rule: NumberRule,
  problems: ProblemList,
): boolean {
  if (value === undefined && rule.optional === true) return true;
  // A template literal on purpose: the import scan of layering_scan_test.ts reads that keyword
  // followed by a quote as an import specifier.
  const lower = rule.exclusiveMin === true ? "above" : `from`;
  const range = `${lower} ${rule.min} to ${rule.max}`;
  const kind = rule.integer === true ? "an integer" : "a number";
  if (typeof value !== "number" || !Number.isFinite(value)) {
    problems.add(path, `must be ${kind} ${range}, got ${describe(value)}`);
    return false;
  }
  const belowMin = rule.exclusiveMin === true ? value <= rule.min : value < rule.min;
  if (belowMin || value > rule.max || (rule.integer === true && !Number.isInteger(value))) {
    problems.add(path, `must be ${kind} ${range}, got ${value}`);
    return false;
  }
  return true;
}

/**
 * Checks a number or a `[min, max]` range (min ≤ max) within the rule; returns the bounds, or
 * undefined when it failed (or is an absent optional value).
 */
export function checkValue(
  value: unknown,
  path: string,
  rule: NumberRule,
  problems: ProblemList,
): readonly [number, number] | undefined {
  if (value === undefined && rule.optional === true) return undefined;
  if (!Array.isArray(value)) {
    return checkNumber(value, path, { ...rule, optional: false }, problems)
      ? [value as number, value as number]
      : undefined;
  }
  if (value.length !== 2) {
    problems.add(path, `must be a number or a [min, max] pair, got ${value.length} entries`);
    return undefined;
  }
  const strict = { ...rule, optional: false };
  const okMin = checkNumber(value[0], `${path}[0]`, strict, problems);
  const okMax = checkNumber(value[1], `${path}[1]`, strict, problems);
  if (!okMin || !okMax) return undefined;
  if (value[0] > value[1]) {
    problems.add(path, `min ${value[0]} is greater than max ${value[1]}`);
    return undefined;
  }
  return [value[0], value[1]];
}

/** Checks one of a fixed set of strings. */
export function checkEnum(
  value: unknown,
  path: string,
  allowed: readonly string[],
  optional: boolean,
  problems: ProblemList,
): boolean {
  if (value === undefined && optional) return true;
  if (typeof value === "string" && allowed.includes(value)) return true;
  problems.add(
    path,
    `must be one of ${allowed.map((a) => `"${a}"`).join(", ")}, got ${describe(value)}`,
  );
  return false;
}

/** A short description of a bad value for a message. */
export function describe(value: unknown): string {
  if (value === undefined) return "nothing";
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "string") return `"${value}"`;
  if (typeof value === "object") return "an object";
  return String(value);
}
