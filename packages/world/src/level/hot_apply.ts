/**
 * Hot apply (AST-09 for documents, M04 §6.9): the document diff by Stable ID between two resolved
 * Levels, applied at a Tick boundary without touching unchanged Components.
 *
 * Changed Components are replaced through remove + add (so physics and other query hooks rebuild;
 * a present `transform` is overwritten in place, see `replaceComponent`),
 * new Stable IDs spawn, vanished ones despawn. Entities with `atSpawnPoint` keep their runtime
 * `transform` (their authored position matters only when no Spawn Point exists) and every Entity
 * keeps its `characterState`. Entities without a `uid` are never touched.
 *
 * @module
 */

import {
  applyHierarchy,
  coreErrors,
  decodeComponentData,
  type EntityId,
  setFieldAtPath,
  type ValidationProblem,
  type World,
} from "@toyart/core";
import type { ResolvedLevel, ResolvedLevelEntry } from "../seams.ts";
import { spawnResolvedEntries } from "./load_level.ts";

/** What changed between two resolved Levels, by Stable ID. */
export interface LevelDiff {
  /** Stable IDs new in the document. */
  readonly spawn: readonly string[];
  /** Stable IDs gone from the document. */
  readonly despawn: readonly string[];
  /** Stable ID -> Component names whose authored data changed (null value = removed). */
  readonly change: Readonly<Record<string, readonly string[]>>;
  readonly settingsChanged: boolean;
}

/** Components hot apply never replaces on a live Entity (runtime state). */
const KEPT_COMPONENTS = new Set(["characterState", "characterIntent"]);

/** JSON text with object keys sorted, for comparisons. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(item).sort()) sorted[key] = item[key];
    return sorted;
  });
}

/** The diff between two resolved Levels (Components compared by their document-form data). */
export function diffResolvedLevels(before: ResolvedLevel, after: ResolvedLevel): LevelDiff {
  const old = new Map<string, ResolvedLevelEntry>();
  for (const entry of before.entries) old.set(entry.uid, entry);
  const next = new Set<string>();
  const spawn: string[] = [];
  const change: Record<string, string[]> = {};
  for (const entry of after.entries) {
    next.add(entry.uid);
    const previous = old.get(entry.uid);
    if (previous === undefined) {
      spawn.push(entry.uid);
      continue;
    }
    const names = new Set([...Object.keys(previous.data), ...Object.keys(entry.data)]);
    const changed = [...names].filter((name) =>
      stableJson(previous.data[name]) !== stableJson(entry.data[name])
    );
    if (stableJson(previous.prefabInstance) !== stableJson(entry.prefabInstance)) {
      changed.push("prefabInstance");
    }
    if (changed.length > 0) change[entry.uid] = changed.sort();
  }
  const despawn = before.entries.map((entry) => entry.uid).filter((uid) => !next.has(uid));
  return {
    spawn,
    despawn,
    change,
    settingsChanged: stableJson(before.document.settings ?? {}) !==
      stableJson(after.document.settings ?? {}),
  };
}

/** Applies a diff at a Tick boundary (outside phases): remove + add for changed Components (physics rebuilds through its hooks), spawn/despawn by Stable ID, then applyHierarchy. */
export function applyLevelDiff(world: World, after: ResolvedLevel, diff: LevelDiff): void {
  if (world.phase !== null) {
    throw coreErrors.calledInsidePhase({ method: "applyLevelDiff()", phase: world.phase });
  }
  const stableIds = world.resource("stableIds");
  for (const uid of diff.despawn) {
    const id = stableIds.get(uid);
    const entity = id === undefined ? undefined : world.get(id);
    if (entity !== undefined) world.despawn(entity);
  }
  world.flush();
  const spawning = new Set(diff.spawn);
  const entries = after.entries.filter((entry) => spawning.has(entry.uid));
  if (entries.length > 0) spawnResolvedEntries(world, { entries }, after.document.name);

  const byUid = new Map(after.entries.map((entry) => [entry.uid, entry]));
  for (const uid of Object.keys(diff.change)) {
    const id = stableIds.get(uid);
    const entity = id === undefined ? undefined : world.get(id);
    const entry = byUid.get(uid);
    if (entity === undefined || entry === undefined) continue;
    const keepsTransform = entity.atSpawnPoint !== undefined;
    for (const name of diff.change[uid]) {
      if (KEPT_COMPONENTS.has(name) || (name === "transform" && keepsTransform)) continue;
      if (name === "prefabInstance") {
        replaceComponent(world, entity, name, prefabInstanceOf(entry));
        continue;
      }
      const value = Object.hasOwn(entry.data, name)
        ? entry.data[name] as Readonly<Record<string, unknown>> | null
        : undefined;
      if (value === undefined || value === null) {
        if ((entity as unknown as Record<string, unknown>)[name] !== undefined) {
          world.remove(entity, name as never);
        }
        continue;
      }
      replaceComponent(
        world,
        entity,
        name,
        decodeLive(world, name, value, `${entry.source}.${name}`),
      );
    }
  }
  if (diff.settingsChanged) applySettings(world, after);
  applyHierarchy(world);
}

/** The runtime `prefabInstance` of an entry (undefined for plain entries). */
function prefabInstanceOf(entry: ResolvedLevelEntry): Record<string, unknown> | undefined {
  if (entry.prefabInstance === null) return undefined;
  return {
    prefab: entry.prefabInstance.prefab,
    path: entry.prefabInstance.path,
    unresolved: entry.prefabInstance.unresolved === true,
  };
}

/**
 * Remove + add, so query hooks rebuild derived state (undefined removes only). A present
 * `transform` is overwritten in place instead: removing it would leave physics Components without
 * a transform for a moment (TAE6103), and physics follows a written transform like a teleport.
 */
function replaceComponent(
  world: World,
  entity: NonNullable<ReturnType<World["get"]>>,
  name: string,
  data: Record<string, unknown> | undefined,
): void {
  const present = (entity as unknown as Record<string, unknown>)[name] !== undefined;
  if (name === "transform" && present && data !== undefined) {
    world.add(entity, "transform", data as never);
    return;
  }
  if (present) {
    world.remove(entity, name as never);
  }
  if (data !== undefined) world.add(entity, name as never, data as never);
}

/** Document-form data -> runtime data, references resolved through the live Stable ID index. */
function decodeLive(
  world: World,
  name: string,
  value: Readonly<Record<string, unknown>>,
  path: string,
): Record<string, unknown> {
  const component = world.registry.component(name);
  if (component === undefined) {
    throw coreErrors.unknownComponent({
      name,
      site: "applyLevelDiff()",
      candidates: world.registry.similarNames("component", name),
    });
  }
  const refs: { fieldPath: readonly (string | number)[]; ref: string }[] = [];
  const problems: ValidationProblem[] = [];
  const data = decodeComponentData(
    component,
    value,
    {
      purpose: "authored",
      onRef: (fieldPath, ref) => refs.push({ fieldPath: [...fieldPath], ref }),
    },
    problems,
    path,
  );
  if (problems.length > 0) {
    throw coreErrors.invalidComponentData({ site: "applyLevelDiff()" }, problems);
  }
  const stableIds = world.resource("stableIds");
  for (const { fieldPath, ref } of refs) {
    const target: EntityId | undefined = stableIds.get(ref.startsWith("/") ? ref.slice(1) : ref);
    setFieldAtPath(data, fieldPath, target ?? null);
  }
  return data;
}

/** Re-applies the Level's style (instant) and Perspective. */
function applySettings(world: World, level: ResolvedLevel): void {
  const settings = level.document.settings;
  if (settings?.perspective !== undefined) world.resource("perspective").set(settings.perspective);
  if (settings?.style !== undefined) world.resource("style").set(settings.style);
}
