/**
 * Saving a Level (WLD-01 "save", M04 §6.8): the live World merged onto the document it was loaded
 * from, so load -> save reproduces the file's canonical form.
 *
 * @module
 */

import type { Entity, World } from "@toyart/core";
import { isRecord, setOwn } from "../entities/document_data.ts";
import type { EntityDocument } from "../entities/entity_document.ts";
import { isInstanceEntry } from "../entities/entry_rules.ts";
import { isComponentKey } from "../entities/migrate_entity_entries.ts";
import { type EntryData, mapEntryReferences } from "../prefabs/prefab_patches.ts";
import { joinPath, mapRenamedPaths } from "../prefabs/resolve_prefab.ts";
import type { LevelDocument } from "./level_document.ts";
import { fullOf, instancePatch, LiveEncoder, pinKeys } from "./save_diff.ts";

/** True when core.hierarchy derives the Entity's transform from a parent. */
function isHierarchyChild(entity: Entity): boolean {
  return entity.parent !== undefined && entity.parent.entity !== null;
}

/** Options of {@link levelDocumentFromWorld}. */
export interface LevelSaveOptions {
  /** The document the World was loaded from: name, settings, script, entry order and unspawned entries come from it. */
  readonly base: LevelDocument;
  /**
   * Default false: a base entry whose Entity is not alive is kept verbatim. true (the M08 editor's
   * explicit delete): such entries are removed and their ids appended to `retiredIds`.
   */
  readonly removeMissing?: boolean;
}

/**
 * World -> Level document (authored purpose, compact), as a **merge onto `base`**:
 * - Base entries are visited in base order. An entry with a live Entity of that Stable ID is
 *   rewritten from the World. An entry without one (not spawned: `persistence.editorOnly`, an
 *   unresolved Prefab; or despawned by gameplay or a Level Script) is copied verbatim unless
 *   `removeMissing`.
 * - A plain entry is rewritten as the compact encoding of its live Components.
 * - An instance entry (prefabInstance.path "") is rewritten as: every patch key the base entry
 *   already had, with its live value **even when that value equals the resolved Prefab's** (an
 *   author's pin stays a pin), plus diffs against the resolved Prefab for keys it did not have;
 *   `$overrides` the same way per child path; removed Components as `null`, cleared optional fields
 *   as `null` (§4.2). Its children are not written separately. An unresolved instance is copied
 *   back unchanged.
 * - Live Entities with a `uid` that no base entry names are appended in EntityId order (entries
 *   whose uid has a "/" belong to their instance and are never appended).
 * - Entities without a `uid` (script and System spawns) are not written.
 * - `componentVersions` = current version of every Component the result uses (R5); `retiredIds` =
 *   base's plus the ids removed by `removeMissing`.
 *
 * Plain entries pin their keys the same way: a field the base entry wrote is written again with its
 * live value even when it equals the default.
 */
export function levelDocumentFromWorld(world: World, options: LevelSaveOptions): LevelDocument {
  const base = options.base;
  const encoder = new LiveEncoder(world);
  const stableIds = world.resource("stableIds");
  const named = new Set<string>();
  const retired = new Set(base.retiredIds ?? []);
  const entities: EntityDocument[] = [];
  // References into missing Prefabs were set aside (null) at load; saving keeps the authored text.
  const unresolved = new Set<string>();
  for (const entity of world.entities) {
    if (entity.prefabInstance?.unresolved === true && entity.uid !== undefined) {
      unresolved.add(entity.uid.value);
    }
  }
  const keepPinned = (pin: unknown, live: unknown) =>
    live === null && typeof pin === "string" && unresolved.has(pin.split("/")[0]);
  for (const raw of base.entities) {
    const entry = raw as Readonly<Record<string, unknown>>;
    const id = String(entry.id);
    named.add(id);
    const liveId = stableIds.get(id);
    const live = liveId === undefined ? undefined : world.get(liveId);
    if (live === undefined) {
      // An editorOnly entry is never deleted by its absence: a runtime load does not spawn it.
      if (options.removeMissing === true && !isEditorOnlyEntry(entry)) retired.add(id);
      else entities.push(raw);
      continue;
    }
    if (live.prefabInstance?.unresolved === true) {
      entities.push(raw);
      continue;
    }
    if (isInstanceEntry(entry)) {
      entities.push(instanceEntry(world, encoder, entry, live) ?? raw);
    } else {
      entities.push(plainEntry(encoder, id, live, entry, keepPinned));
    }
  }
  const appended = [...world.entities]
    .filter((entity) => {
      const uid = entity.uid?.value;
      return typeof uid === "string" && uid !== "" && !uid.includes("/") && !named.has(uid);
    })
    .sort((a, b) => a.id - b.id);
  for (const entity of appended) {
    const id = entity.uid!.value;
    const prefab = entity.prefabInstance;
    const asInstance = prefab !== undefined && prefab.path === "" && !prefab.unresolved
      ? instanceEntry(world, encoder, { id, $prefab: prefab.prefab }, entity)
      : undefined;
    entities.push(asInstance ?? plainEntry(encoder, id, entity, {}));
  }
  encoder.finish();

  const document: Record<string, unknown> = {};
  for (const key of Object.keys(base)) {
    if (key !== "entities" && key !== "componentVersions" && key !== "retiredIds") {
      setOwn(document, key, (base as unknown as Record<string, unknown>)[key]);
    }
  }
  document.componentVersions = versionsOf(world, base, entities);
  if (retired.size > 0) document.retiredIds = [...retired].sort();
  document.entities = entities;
  return document as unknown as LevelDocument;
}

/** Internal (also Prefab saves): a plain entry from the live Entity, with the base entry's keys pinned. */
export function plainEntry(
  encoder: LiveEncoder,
  id: string,
  live: Entity,
  base: Readonly<Record<string, unknown>>,
  keepPinned?: (pin: unknown, live: unknown) => boolean,
): EntityDocument {
  const compact = encoder.components(live, true);
  const full = encoder.components(live, false);
  if (isHierarchyChild(live)) {
    // core.hierarchy derives a parented Entity's transform: the authored one stays as written.
    delete compact.transform;
    if (isRecord(base.transform)) compact.transform = base.transform as Record<string, unknown>;
  }
  const out: Record<string, unknown> = { id };
  for (const name of Object.keys(compact)) {
    const pin = Object.hasOwn(base, name) ? base[name] : undefined;
    const component = encoder.world.registry.component(name);
    setOwn(
      out,
      name,
      isRecord(pin) && component !== undefined
        ? pinKeys(component.fields, compact[name], full[name], pin, keepPinned)
        : compact[name],
    );
  }
  return out as EntityDocument;
}

/** Internal (also Prefab saves): an instance entry from its live Entities; undefined when its Prefab cannot be resolved. */
export function instanceEntry(
  world: World,
  encoder: LiveEncoder,
  entry: Readonly<Record<string, unknown>>,
  root: Entity,
): EntityDocument | undefined {
  const id = String(entry.id);
  const prefabId = String(entry.$prefab);
  let resolved;
  try {
    resolved = world.resource("prefabs").resolve(prefabId);
  } catch {
    return undefined;
  }
  const absolute = (ref: string) =>
    ref.startsWith("/") ? ref.slice(1) : ref === "root" ? id : `${id}/${ref}`;
  const basePins: Record<string, Readonly<Record<string, unknown>>> = {};
  const overridesIn = isRecord(entry.$overrides) ? entry.$overrides : {};
  for (const key of Object.keys(overridesIn)) {
    const patch = overridesIn[key];
    if (isRecord(patch)) setOwn(basePins, mapRenamedPaths(resolved, key), patch);
  }
  const out: Record<string, unknown> = { id, $prefab: prefabId };
  const overrides: Record<string, unknown> = {};
  const stableIds = world.resource("stableIds");
  for (const child of resolved.entries) {
    const childId = child.path === "" ? root.id : stableIds.get(joinPath(id, child.path));
    const live = childId === undefined ? undefined : world.get(childId);
    if (live === undefined) {
      // A child that is not spawned (editorOnly, or despawned) keeps its authored overrides.
      if (child.path !== "" && Object.hasOwn(basePins, child.path)) {
        setOwn(overrides, child.path, basePins[child.path]);
      }
      continue;
    }
    const expected = mapEntryReferences(world.registry, child.data as EntryData, absolute);
    const pins = child.path === ""
      ? componentPins(entry)
      : Object.hasOwn(basePins, child.path)
      ? basePins[child.path]
      : {};
    const liveMaps = {
      full: encoder.components(live, false),
      compact: encoder.components(live, true),
    };
    if (isHierarchyChild(live)) {
      // A parented Entity's transform is derived by core.hierarchy: compare the authored one.
      delete liveMaps.full.transform;
      delete liveMaps.compact.transform;
      const authored = isRecord(pins.transform) ? pins.transform : expected.transform;
      if (authored !== undefined && authored !== null) {
        const transform = world.registry.component("transform")!;
        liveMaps.full.transform = fullOf(transform, authored as Record<string, unknown>);
        liveMaps.compact.transform = authored as Record<string, unknown>;
      }
    }
    const patch = instancePatch(world, liveMaps, expected, pins);
    if (child.path === "") {
      for (const name of Object.keys(patch)) setOwn(out, name, patch[name]);
    } else if (Object.keys(patch).length > 0 || Object.hasOwn(basePins, child.path)) {
      setOwn(overrides, child.path, patch);
    }
  }
  if (Object.keys(overrides).length > 0) out.$overrides = overrides;
  return out as EntityDocument;
}

/** True when the entry itself writes `persistence.editorOnly: true`. */
function isEditorOnlyEntry(entry: Readonly<Record<string, unknown>>): boolean {
  const persistence = entry.persistence;
  return isRecord(persistence) && persistence.editorOnly === true;
}

/** The Component keys of an instance entry (its root patch). */
function componentPins(entry: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(entry)) if (isComponentKey(key)) setOwn(out, key, entry[key]);
  return out;
}

/** Base's versions (current, since the base is migrated) plus every Component the result uses. */
function versionsOf(
  world: World,
  base: LevelDocument,
  entities: readonly EntityDocument[],
): Record<string, number> {
  const used = new Set<string>(Object.keys(base.componentVersions));
  const visit = (map: Readonly<Record<string, unknown>>) => {
    for (const key of Object.keys(map)) if (isComponentKey(key)) used.add(key);
  };
  for (const entry of entities) {
    const record = entry as Readonly<Record<string, unknown>>;
    visit(record);
    if (isRecord(record.$overrides)) {
      for (const patch of Object.values(record.$overrides)) if (isRecord(patch)) visit(patch);
    }
  }
  const out: Record<string, number> = {};
  for (const name of [...used].sort()) {
    const component = world.registry.component(name);
    out[name] = component?.version ?? base.componentVersions[name] ?? 1;
  }
  return out;
}
