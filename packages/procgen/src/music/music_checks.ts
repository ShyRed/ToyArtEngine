/**
 * Shared helpers of the music data checks (internal): name patterns, list checks and the throw
 * that turns a problem list into one TAE7960–7962 error listing every problem.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { describe, isRecord, join, type ProblemList } from "../sfx/sfx_checks.ts";

/** camelCase names: Music Layers and Toy Instruments. */
export const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;
/** kebab-case names: Music Styles. */
export const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Music Section names: letters, digits, `-` and `_`. */
export const SECTION_NAME = /^[A-Za-z0-9_-]+$/;

/**
 * Reports a required string that does not match `pattern`, or that names an `Object.prototype`
 * member (`constructor`, `toString`, ...: names index plain records); returns whether it passed.
 */
export function checkName(
  value: unknown,
  path: string,
  pattern: RegExp,
  what: string,
  problems: ProblemList,
): boolean {
  if (typeof value === "string" && pattern.test(value)) {
    if (!(value in Object.prototype)) return true;
    problems.add(path, `must not be "${value}", a reserved JavaScript property name`);
    return false;
  }
  problems.add(path, `must be ${what}, got ${describe(value)}`);
  return false;
}

/** Reports a missing or blank description. */
export function checkDoc(value: unknown, path: string, problems: ProblemList): void {
  if (typeof value !== "string" || value.trim() === "") {
    problems.add(path, "must be a non-empty description");
  }
}

/**
 * Checks a list of `min..max` entries and each entry with `check`; returns the list when it is
 * one (entries may still be bad), else undefined.
 */
export function checkList(
  value: unknown,
  path: string,
  bounds: { readonly min: number; readonly max: number },
  check: (entry: unknown, entryPath: string) => void,
  problems: ProblemList,
): readonly unknown[] | undefined {
  if (!Array.isArray(value) || value.length < bounds.min || value.length > bounds.max) {
    problems.add(path, `must be a list of ${bounds.min} to ${bounds.max} entries`);
    return undefined;
  }
  value.forEach((entry, i) => check(entry, `${path}[${i}]`));
  return value;
}

/** Checks a plain object and returns it typed, or reports it. */
export function checkRecord(
  value: unknown,
  path: string,
  shape: string,
  problems: ProblemList,
): Record<string, unknown> | undefined {
  if (isRecord(value)) return value;
  problems.add(path === "" ? "(value)" : path, `must be an object ${shape}`);
  return undefined;
}

/** Reports each name that appears more than once in `names` (at the path of its repeat). */
export function checkUnique(
  names: readonly unknown[],
  pathOf: (index: number) => string,
  problems: ProblemList,
): void {
  const seen = new Set<unknown>();
  names.forEach((name, i) => {
    if (typeof name !== "string") return;
    if (seen.has(name)) problems.add(pathOf(i), `"${name}" is used twice; names are unique`);
    seen.add(name);
  });
}

/** `path` + `.key`, or `path[key]` for a key that is not an identifier. */
export function keyPath(path: string, key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? join(path, key) : `${path}["${key}"]`;
}

/** The first problem and how many more, for a TAE79xx error's parameters. */
export function firstProblem(
  problems: readonly ValidationProblem[],
): { path: string; reason: string; more: number } | undefined {
  const [first] = problems;
  if (first === undefined) return undefined;
  return { path: first.path, reason: first.message, more: problems.length - 1 };
}
