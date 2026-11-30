/**
 * The core and world seams of M08 the editor calls (§4.4, §5.1, §13.3): `syncHierarchy`,
 * `restoreWorldDump`, `equalWorldDumps`, `describeWorldDumpDifferences`, `allocateStableId` and
 * `runLevelScript`.
 *
 * Streams A2 (`@toyart/core`, `@toyart/world`) own the real functions. This module is the one
 * place the editor reaches them; until they land it holds small local versions with the contract's
 * signatures (see the Implementation note in M08 §5). When A2 merges, each body becomes a
 * re-export and nothing else in the editor changes.
 *
 * @module
 */

import {
  applyHierarchy,
  deriveSeed,
  ENTRY_ID_PATTERN,
  getLogger,
  SeededRandom,
  type World,
} from "@toyart/core";
import { type LevelDocument, loadWorldDump, type WorldDumpDocument } from "@toyart/world";

/** Recomputes the transform of every Entity with `parent` now (M08 §5.1). */
export function syncHierarchy(world: World): void {
  applyHierarchy(world);
}

/** Despawns every Entity, then `loadWorldDump(world, dump)`. Outside a phase (M08 §4.4). */
export function restoreWorldDump(world: World, dump: WorldDumpDocument): void {
  for (const entity of [...world.entities]) {
    if (world.isAlive(entity)) world.despawn(entity);
  }
  loadWorldDump(world, dump);
  syncHierarchy(world);
}

/** True when the dumps describe the same World (M08 §4.4; `tick` and `purpose` ignored). */
export function equalWorldDumps(a: WorldDumpDocument, b: WorldDumpDocument): boolean {
  return describeWorldDumpDifferences(a, b, 1).length === 0;
}

/** Human-readable differences (at most `limit`, default 20). */
export function describeWorldDumpDifferences(
  a: WorldDumpDocument,
  b: WorldDumpDocument,
  limit = 20,
): readonly string[] {
  const out: string[] = [];
  const add = (text: string) => {
    if (out.length < limit) out.push(text);
  };
  if (a.seed !== b.seed) add(`seed: ${a.seed} != ${b.seed}`);
  if (a.level.name !== b.level.name || a.level.id !== b.level.id) add("level differs");
  if (stableJson(a.componentVersions) !== stableJson(b.componentVersions)) {
    add("componentVersions differ");
  }
  const left = normalizedEntries(a);
  const right = normalizedEntries(b);
  for (const [id, entry] of left) {
    const other = right.get(id);
    if (other === undefined) add(`entity "${id}" only in the first dump`);
    else if (other !== entry) add(`entity "${id}" differs: ${entry} != ${other}`);
  }
  for (const id of right.keys()) {
    if (!left.has(id)) add(`entity "${id}" only in the second dump`);
  }
  return out;
}

/**
 * Entries by comparison key: the Stable ID, or `#<n>` (the n-th uid-less entry in dump order).
 * Local references `~<EntityId>` are rewritten to `#<n>` so respawned Entities compare equal.
 */
function normalizedEntries(dump: WorldDumpDocument): Map<string, string> {
  const local = new Map<string, string>();
  let n = 0;
  for (const entry of dump.entities) {
    if (entry.id.startsWith("~")) local.set(entry.id, `#${n++}`);
  }
  const out = new Map<string, string>();
  for (const entry of dump.entities) {
    const key = local.get(entry.id) ?? entry.id;
    const rewritten = JSON.stringify(
      sortKeys({ ...entry, id: key }),
      (_key, value) => typeof value === "string" && local.has(value) ? local.get(value) : value,
    );
    out.set(key, rewritten);
  }
  return out;
}

function stableJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/** A copy with object keys sorted (dump key order follows insertion, which respawns change). */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/**
 * A new Stable ID `<base>-<n>` (smallest n >= 1) not used by a live Entity nor listed in
 * `reserved`. `base` is kebab-cased and cut to fit ENTRY_ID_PATTERN (M08 §5.1).
 */
export function allocateStableId(
  world: World,
  base: string,
  reserved: ReadonlySet<string> = new Set(),
): string {
  let stem = base
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (stem === "" || !/^[a-z0-9]/.test(stem)) stem = `entity${stem === "" ? "" : "-" + stem}`;
  const stableIds = world.resource("stableIds");
  for (let n = 1;; n++) {
    const suffix = `-${n}`;
    const id = `${stem.slice(0, 40 - suffix.length).replace(/-$/, "")}${suffix}`;
    if (!ENTRY_ID_PATTERN.test(id)) continue;
    if (stableIds.get(id) === undefined && !reserved.has(id)) return id;
  }
}

/**
 * Runs the Level Script of `level` once now (M08 §13.3 `runLevelScript`). The world seam reads
 * the current Level itself; this local version takes the Edit State's document.
 */
export function runLevelScript(world: World, level: LevelDocument | null): void {
  if (level === null || level.script === undefined) return;
  const script = world.resource("levelScripts").get(level.script);
  script(world, {
    random: new SeededRandom(deriveSeed(world.seed, "level", level.name)),
    log: getLogger("level"),
    spawnPoint: level.settings && "spawnPoint" in level.settings
      ? String((level.settings as { spawnPoint?: string }).spawnPoint ?? "default")
      : "default",
  });
}
