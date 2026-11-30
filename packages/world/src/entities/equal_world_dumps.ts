/**
 * World dump equality (M08 §4.4): the check behind the editor's exact restore (E4) and exact undo
 * (E5). Two dumps of the same state taken at different times differ in EntityIds and entry order,
 * so Entities are matched by Stable ID, Entities without one by their order in the dump, and
 * references by what they point at.
 *
 * @module
 */

import { isLocalRef } from "@toyart/core";
import type { EntityDocument } from "./entity_document.ts";
import type { WorldDumpDocument } from "./world_dump.ts";

/** Default number of differences {@link describeWorldDumpDifferences} reports. */
const DEFAULT_LIMIT = 20;

/**
 * Compares two World dumps for the editor's exact-restore and exact-undo guarantees: equal
 * `seed`, `level`, `componentVersions` and entities. Entities are matched by Stable ID; Entities
 * without one are compared in dump order; Entity references compare by the referenced Entity's
 * Stable ID (or dump position). `tick` and `purpose` are not compared.
 */
export function equalWorldDumps(a: WorldDumpDocument, b: WorldDumpDocument): boolean {
  return describeWorldDumpDifferences(a, b, 1).length === 0;
}

/** Human-readable differences (at most `limit`, default 20) for test failures and the editor log. */
export function describeWorldDumpDifferences(
  a: WorldDumpDocument,
  b: WorldDumpDocument,
  limit: number = DEFAULT_LIMIT,
): readonly string[] {
  const out: string[] = [];
  const report = (text: string): boolean => {
    if (out.length < limit) out.push(text);
    return out.length >= limit;
  };
  if (a.seed !== b.seed && report(`seed: ${a.seed} vs ${b.seed}`)) return out;
  if (diffValues("level", a.level, b.level, report)) return out;
  if (diffValues("componentVersions", a.componentVersions, b.componentVersions, report)) {
    return out;
  }
  const left = normalizedDump(a);
  const right = normalizedDump(b);
  for (const [key, entry] of left.entries) {
    const other = right.entries.get(key);
    if (other === undefined) {
      if (report(`entity ${key}: only in the first dump`)) return out;
      continue;
    }
    if (diffValues(`entity ${key}`, entry, other, report)) return out;
  }
  for (const key of right.entries.keys()) {
    if (!left.entries.has(key) && report(`entity ${key}: only in the second dump`)) return out;
  }
  for (const list of ["negativeZero", "nonFinite"] as const) {
    if (diffValues(list, left[list], right[list], report)) return out;
  }
  return out;
}

/** A dump with position-independent keys. */
interface NormalizedDump {
  /** Entry key ("crate-1" or "#3" for the fourth uid-less entry) -> entry with mapped references. */
  readonly entries: ReadonlyMap<string, unknown>;
  /** Sorted paths, rewritten to entry keys ("crate-1.mover.speed"). */
  readonly negativeZero: readonly string[];
  readonly nonFinite: readonly string[];
}

/** Keys entries by Stable ID (or "#<n>" in dump order) and rewrites local references to those keys. */
function normalizedDump(dump: WorldDumpDocument): NormalizedDump {
  const local = new Map<string, string>();
  const keys: string[] = [];
  let unnamed = 0;
  for (const entry of dump.entities) {
    if (isLocalRef(entry.id)) {
      const key = `#${unnamed++}`;
      local.set(entry.id, key);
      keys.push(key);
    } else {
      keys.push(`"${entry.id}"`);
    }
  }
  const mapRef = (value: unknown): unknown =>
    typeof value === "string" && local.has(value) ? local.get(value) : value;
  const entries = new Map<string, unknown>();
  dump.entities.forEach((entry: EntityDocument, index) => {
    const { id: _id, ...rest } = entry as unknown as Record<string, unknown>;
    entries.set(keys[index], mapStrings(rest, mapRef));
  });
  const paths = (list: readonly string[] | undefined) =>
    (list ?? []).map((path) => {
      const match = /^entities\[(\d+)\](.*)$/.exec(path);
      return match === null ? path : `${keys[Number(match[1])] ?? match[1]}${match[2]}`;
    }).sort();
  return {
    entries,
    negativeZero: paths(dump.negativeZero),
    nonFinite: paths(dump.nonFinite),
  };
}

/** A deep copy of a JSON value with every string passed through `map`. */
function mapStrings(value: unknown, map: (text: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = mapStrings(item, map);
    return out;
  }
  return map(value);
}

/**
 * Reports the differences between two JSON values under `path` (object key order is ignored).
 * Returns true once `report` says the limit is reached.
 */
function diffValues(
  path: string,
  a: unknown,
  b: unknown,
  report: (text: string) => boolean,
): boolean {
  if (Object.is(a, b)) return false;
  const bothObjects = typeof a === "object" && a !== null && typeof b === "object" && b !== null;
  if (!bothObjects || Array.isArray(a) !== Array.isArray(b)) {
    return report(`${path}: ${show(a)} vs ${show(b)}`);
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) {
    return report(`${path}: ${a.length} items vs ${b.length} items`);
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    const child = Array.isArray(a) ? `${path}[${key}]` : `${path}.${key}`;
    if (!Object.hasOwn(left, key)) {
      if (report(`${child}: missing in the first dump`)) return true;
    } else if (!Object.hasOwn(right, key)) {
      if (report(`${child}: missing in the second dump`)) return true;
    } else if (diffValues(child, left[key], right[key], report)) {
      return true;
    }
  }
  return false;
}

/** A short JSON form of a value for messages (-0 kept visible). */
function show(value: unknown): string {
  if (Object.is(value, -0)) return "-0";
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}
