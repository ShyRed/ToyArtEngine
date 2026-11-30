/**
 * Prefab overrides for the editor (M08 §11, EDT-08): read an instance's overrides against its
 * Prefab, and apply them to the Prefab document ("apply overrides").
 *
 * @module
 */

import { coreErrors, type World } from "@toyart/core";
import { isRecord, setOwn } from "../entities/document_data.ts";
import type { EntityDocument } from "../entities/entity_document.ts";
import { isComponentKey } from "../entities/migrate_entity_entries.ts";
import { instanceEntry } from "../level/save_level.ts";
import { LiveEncoder } from "../level/save_diff.ts";
import { worldErrors } from "../world_errors.ts";
import type { PrefabDocument } from "./prefab_document.ts";

/**
 * The instance's overrides (root patch and $overrides by path) against its resolved Prefab: the
 * instance entry `levelDocumentFromWorld` would write for it with no authored pins, so only fields
 * that differ from the Prefab appear (removed Components and cleared optional fields as null).
 * TAE1002 when no live Entity has the Stable ID; TAE7401/TAE7402 when the Entity is not an
 * instance root of a loaded Prefab.
 */
export function instanceOverrides(world: World, instanceUid: string): EntityDocument {
  const id = world.resource("stableIds").get(instanceUid);
  const root = id === undefined ? undefined : world.get(id);
  if (root === undefined) {
    throw coreErrors.entityNotAlive({
      entity: -1,
      operation: `instanceOverrides("${instanceUid}")`,
    });
  }
  const prefab = root.prefabInstance;
  if (prefab === undefined || prefab.path !== "" || prefab.unresolved) {
    throw worldErrors.unknownPrefab({ prefab: prefab?.prefab ?? instanceUid, candidates: [] });
  }
  const encoder = new LiveEncoder(world);
  const entry = instanceEntry(world, encoder, { id: instanceUid, $prefab: prefab.prefab }, root);
  encoder.finish();
  if (entry === undefined) world.resource("prefabs").resolve(prefab.prefab); // throws its error
  return entry ?? { id: instanceUid, $prefab: prefab.prefab };
}

/**
 * A Prefab document with the instance's overrides applied to it (apply): the root patch merges
 * into the "root" entry, `$overrides[path]` into the entry with that id; a deeper path ("gear/arm")
 * goes into the `$overrides` of the nested instance entry "gear". Patches merge field-wise; `null`
 * removes a Component or clears a field. In a Prefab Variant, a patch for a base entity without a
 * patch entry adds one. `componentVersions` gains newly used Components at version 1 unless the
 * document already lists them (overrides carry no versions; the caller saves through the loader,
 * which checks them). The input is not changed.
 */
export function applyOverridesToPrefab(
  prefab: PrefabDocument,
  overrides: EntityDocument,
): PrefabDocument {
  const entities = prefab.entities.map((entry) =>
    structuredClone(entry) as Record<string, unknown>
  );
  const byId = new Map(entities.map((entry) => [String(entry.id), entry]));
  const used = new Set<string>(Object.keys(prefab.componentVersions));
  const entryFor = (id: string): Record<string, unknown> | undefined => {
    let entry = byId.get(id);
    if (entry === undefined && prefab.base !== undefined) {
      entry = { id };
      entities.push(entry);
      byId.set(id, entry);
    }
    return entry;
  };
  // Patch entries (variant patches, instance entries) keep null: it clears what they inherit.
  const isPatchEntry = (entry: Readonly<Record<string, unknown>>) =>
    typeof entry.$prefab === "string" || (prefab.base !== undefined && entry.$add !== true);
  const apply = (target: Record<string, unknown>, patch: Readonly<Record<string, unknown>>) => {
    const keepNulls = isPatchEntry(target);
    for (const key of Object.keys(patch)) {
      if (!isComponentKey(key)) continue;
      used.add(key);
      mergePatch(target, key, patch[key], keepNulls);
    }
  };

  const rootPatch = overrides as unknown as Readonly<Record<string, unknown>>;
  const root = entryFor("root");
  if (root !== undefined) apply(root, rootPatch);
  const paths = isRecord(rootPatch.$overrides) ? rootPatch.$overrides : {};
  for (const path of Object.keys(paths)) {
    const patch = paths[path];
    if (!isRecord(patch)) continue;
    const [first, ...rest] = path.split("/");
    const entry = entryFor(first);
    if (entry === undefined) continue;
    if (rest.length === 0) {
      apply(entry, patch);
    } else {
      const nested = isRecord(entry.$overrides) ? entry.$overrides : {};
      const childPath = rest.join("/");
      const target = isRecord(nested[childPath])
        ? nested[childPath] as Record<string, unknown>
        : {};
      for (const key of Object.keys(patch)) {
        if (!isComponentKey(key)) continue;
        used.add(key);
        mergePatch(target, key, patch[key], true);
      }
      setOwn(nested, childPath, target);
      entry.$overrides = nested;
    }
  }

  const componentVersions: Record<string, number> = {};
  for (const name of [...used].sort()) {
    componentVersions[name] = prefab.componentVersions[name] ?? 1;
  }
  return { ...prefab, componentVersions, entities: entities as unknown as EntityDocument[] };
}

/**
 * Merges one Component patch into an entry: objects merge field-wise. A null (removed Component,
 * cleared field) is kept in patch entries and deletes the key in full entries.
 */
function mergePatch(
  target: Record<string, unknown>,
  key: string,
  patch: unknown,
  keepNulls: boolean,
): void {
  if (patch === null && !keepNulls) {
    delete target[key];
    return;
  }
  const current = target[key];
  setOwn(
    target,
    key,
    isRecord(current) && isRecord(patch)
      ? mergeObjects(current, patch, keepNulls)
      : structuredClone(patch),
  );
}

/** A deep merge of a JSON patch: objects merge key-wise, others replace; see {@link mergePatch} for null. */
function mergeObjects(
  target: Readonly<Record<string, unknown>>,
  patch: Readonly<Record<string, unknown>>,
  keepNulls: boolean,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...target };
  for (const key of Object.keys(patch)) mergePatch(out, key, patch[key], keepNulls);
  return out;
}
