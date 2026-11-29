/**
 * Path-based leaf diff (M04 §3.4, invariant D3): what a migration step declares about the leaf
 * paths it changes, and the check that no step drops data silently. Used by document migrations
 * (`@toyart/assets`) and Component migrations (`component_migration.ts`).
 *
 * Paths use "." and "[]": `entities[].mesh.color`.
 *
 * @module
 */

import type { ValidationProblem } from "../errors/toyart_error.ts";

/** What a migration step declares about the leaf paths it changes. Paths use "." and "[]": "entities[].mesh.color". */
export interface MigrationPaths {
  /** Old path -> new path. A move of P covers every leaf path that starts with P ("style" covers "style.blend[].weight"). */
  readonly moves?: Readonly<Record<string, string>>;
  /** Paths deleted on purpose; a removal of P covers every leaf path that starts with P. */
  readonly removes?: readonly string[];
}

/** One value still to visit: the value and the path that names it. */
interface PendingLeaf {
  readonly value: unknown;
  readonly path: string;
}

/**
 * Sorted, de-duplicated leaf paths of a JSON value: one path per string, number, boolean or null
 * leaf, and one per empty object or empty array (so an emptied container still counts). Array
 * indices collapse to "[]"; object keys are written as they are (record keys included:
 * "componentVersions.mover").
 */
export function leafPaths(value: unknown): readonly string[] {
  const found = new Set<string>();
  // An explicit stack instead of recursion: document values may be deep.
  const pending: PendingLeaf[] = [{ value, path: "" }];
  while (pending.length > 0) {
    const { value: current, path } = pending.pop()!;
    if (Array.isArray(current)) {
      if (current.length === 0) found.add(path);
      for (const item of current) pending.push({ value: item, path: `${path}[]` });
      continue;
    }
    if (typeof current === "object" && current !== null) {
      const keys = Object.keys(current);
      if (keys.length === 0) found.add(path);
      for (const key of keys) {
        const child = (current as Record<string, unknown>)[key];
        if (child === undefined) continue;
        pending.push({ value: child, path: path === "" ? key : `${path}.${key}` });
      }
      continue;
    }
    if (current !== undefined) found.add(path);
  }
  return [...found].sort();
}

/** True when the declared path `prefix` covers `path` (equal, or a child or list item of it). */
function covers(prefix: string, path: string): boolean {
  return path === prefix || path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}[]`);
}

/**
 * Path-based leaf diff (invariant D3). For every leaf path p of `before`: OK when p is a leaf path of
 * `after`; OK when a declared move m -> t covers p (p = m or p starts with m + "." or m + "[]") and
 * the moved path t + p.slice(m.length) is a leaf path of `after`; OK when a declared removal covers p.
 * Otherwise pushes one TAE7204 problem { path: p, message: "dropped by <label>" }. Also pushes TAE7204
 * for a declared move whose target is missing from `after` (the declaration is wrong). Values are not
 * compared: a migration may change values, never silently lose a field.
 *
 * A move is only checked against the leaves it covers: a move of a field the input does not hold
 * (a compact document) has nothing to move and is never an error.
 */
export function checkNoDroppedLeaves(
  before: unknown,
  after: unknown,
  declared: MigrationPaths,
  label: string,
  problems: ValidationProblem[],
): void {
  const output = new Set(leafPaths(after));
  const moves = Object.entries(declared.moves ?? {});
  const removes = declared.removes ?? [];
  for (const path of leafPaths(before)) {
    if (output.has(path)) continue;
    if (removes.some((removed) => covers(removed, path))) continue;
    const coveringMoves = moves.filter(([from]) => covers(from, path));
    if (coveringMoves.some(([from, to]) => output.has(to + path.slice(from.length)))) continue;
    if (coveringMoves.length > 0) {
      const [from, to] = coveringMoves[0];
      problems.push({
        path,
        message: `dropped by ${label}: the declared move "${from}" -> "${to}" has no target "${
          to + path.slice(from.length)
        }" in the output`,
        expected: `a leaf at "${to + path.slice(from.length)}"`,
        received: "nothing",
      });
      continue;
    }
    problems.push({
      path,
      message: `dropped by ${label}`,
      expected: "the field kept, declared in moves or listed in removes",
      received: "nothing",
    });
  }
}
