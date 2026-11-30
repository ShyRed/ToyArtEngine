/**
 * Saving a Prefab from the World (M08 §11, EDT-08): the Entity tree under one root, by Stable ID,
 * written as a Prefab document. Plain Prefabs are written in full (compact authored form, like
 * `levelDocumentFromWorld`); Prefab Variants (a base document with `base`) are written as patches
 * against the resolved base plus `$add` entries.
 *
 * @module
 */

import type { Entity, World } from "@toyart/core";
import { isRecord, setOwn } from "../entities/document_data.ts";
import type { EntityDocument } from "../entities/entity_document.ts";
import { isComponentKey } from "../entities/migrate_entity_entries.ts";
import { kebabId } from "../level/level_v1_to_v2.ts";
import { instanceEntry, plainEntry } from "../level/save_level.ts";
import { fullOf, instancePatch, LiveEncoder } from "../level/save_diff.ts";
import { worldErrors } from "../world_errors.ts";
import type { PrefabDocument } from "./prefab_document.ts";
import { componentsOf, type EntryData, mapEntryReferences } from "./prefab_patches.ts";
import { prefabTree, type TreeNode } from "./prefab_tree.ts";

/** Options of {@link prefabDocumentFromWorld}. */
export interface PrefabSaveOptions {
  /** Existing document to merge onto (keeps entry order and authored keys), or null to create. */
  readonly base: PrefabDocument | null;
  /** New Prefab name when base is null. */
  readonly name?: string;
}

/**
 * Writes the Entity tree under `root` (by Stable ID) as a Prefab document: `root` becomes entry
 * "root", its descendants keep their paths. Component data relative to defaults, like
 * levelDocumentFromWorld. Fails with TAE7311 for data a document cannot express.
 *
 * The root's `transform.position` is not written (an instance places the Prefab); its rotation and
 * scale are. References to Entities outside the tree are written as absolute references ("/<id>").
 * With a variant base (`base.base`), entities of the resolved base are written as patches (only
 * changed fields and the base document's pinned keys), others as `$add` entries; a base entity that
 * is gone throws TAE7406 (removing base entities is not supported).
 */
export function prefabDocumentFromWorld(
  world: World,
  rootUid: string,
  options: PrefabSaveOptions,
): PrefabDocument {
  const base = options.base;
  const encoder = new LiveEncoder(world);
  const tree = prefabTree(world, rootUid, base);
  const entries = base?.base === undefined
    ? plainEntries(world, encoder, tree, base)
    : variantEntries(world, encoder, tree, base);
  encoder.finish();

  const ordered = orderLikeBase(entries, base);
  const kept = new Set(ordered.map((entry) => entry.id));
  const retired = new Set(base?.retiredIds ?? []);
  for (const entry of base?.entities ?? []) if (!kept.has(entry.id)) retired.add(entry.id);

  const document: Record<string, unknown> = {};
  if (base !== null) {
    for (const key of Object.keys(base)) {
      if (!["entities", "componentVersions", "retiredIds"].includes(key)) {
        setOwn(document, key, (base as unknown as Record<string, unknown>)[key]);
      }
    }
  } else {
    document.type = "prefab";
    document.formatVersion = 1;
    document.id = `prefab.${kebabId(options.name ?? rootUid) || "prefab"}`;
  }
  document.componentVersions = componentVersionsOf(world, base, ordered);
  if (retired.size > 0 && base?.base === undefined) document.retiredIds = [...retired].sort();
  document.entities = ordered;
  return document as unknown as PrefabDocument;
}

/** Full entries: "root" first, then every descendant not covered by a nested instance. */
function plainEntries(
  world: World,
  encoder: LiveEncoder,
  tree: readonly TreeNode[],
  base: PrefabDocument | null,
): EntityDocument[] {
  const baseEntries = new Map((base?.entities ?? []).map((entry) => [entry.id, entry]));
  const out: EntityDocument[] = [];
  for (const node of tree) {
    if (node.covered) continue;
    const pins = (baseEntries.get(node.id) ?? {}) as Readonly<Record<string, unknown>>;
    out.push(entryFor(world, encoder, node, pins, tree));
  }
  return out;
}

/** Variant entries: patches for the base's entities, `$add` entries for new ones. */
function variantEntries(
  world: World,
  encoder: LiveEncoder,
  tree: readonly TreeNode[],
  base: PrefabDocument,
): EntityDocument[] {
  const resolved = world.resource("prefabs").resolve(base.base!);
  const baseEntries = new Map(base.entities.map((entry) => [entry.id, entry]));
  const byPath = new Map(tree.map((node) => [node.path, node]));
  const rootUid = tree[0].uid;
  const out: EntityDocument[] = [];
  for (const child of resolved.entries) {
    if (child.path.includes("/")) continue; // inside a nested instance: its entry covers it
    const id = child.path === "" ? "root" : child.path;
    const node = byPath.get(child.path);
    if (node === undefined) {
      throw worldErrors.prefabChildWithoutParent({ prefab: base.id, entry: id, base: base.base });
    }
    const absolute = (ref: string) =>
      ref.startsWith("/") ? ref.slice(1) : ref === "root" ? rootUid : `${rootUid}/${ref}`;
    const expected = mapEntryReferences(world.registry, child.data as EntryData, absolute);
    const pinEntry = (baseEntries.get(id) ?? {}) as Readonly<Record<string, unknown>>;
    const live = {
      full: encoder.components(node.entity, false),
      compact: encoder.components(node.entity, true),
    };
    if (node.path !== "") {
      // core.hierarchy derives a child's transform: compare the Prefab's own value.
      delete live.full.transform;
      delete live.compact.transform;
      const authored = expected.transform;
      if (authored !== undefined) {
        live.full.transform = fullOf(world.registry.component("transform")!, authored);
        live.compact.transform = authored as Record<string, unknown>;
      }
    }
    delete live.full.parent;
    delete live.compact.parent;
    const withoutParent = { ...expected } as Record<string, Readonly<Record<string, unknown>>>;
    delete withoutParent.parent;
    const patch = instancePatch(world, live, withoutParent, componentsOf(pinEntry));
    if (Object.keys(patch).length > 0 || baseEntries.has(id)) {
      out.push(localized(world, { id, ...patch } as EntityDocument, tree));
    }
  }
  const basePaths = new Set(resolved.entries.map((entry) => entry.path));
  for (const node of tree) {
    // Deeper paths belong to a nested instance, whose entry covers them.
    if (node.covered || basePaths.has(node.path) || node.path.includes("/")) continue;
    const pins = (baseEntries.get(node.id) ?? {}) as Readonly<Record<string, unknown>>;
    out.push({ ...entryFor(world, encoder, node, pins, tree), $add: true } as EntityDocument);
  }
  return out;
}

/** One entry: an instance entry for a nested instance root, else a plain entry. */
function entryFor(
  world: World,
  encoder: LiveEncoder,
  node: TreeNode,
  pins: Readonly<Record<string, unknown>>,
  tree: readonly TreeNode[],
): EntityDocument {
  // A nested instance: a live instance root, or an entry the base document wrote with `$prefab`.
  const prefabId = node.instance
    ? node.entity.prefabInstance?.prefab
    : typeof pins.$prefab === "string"
    ? pins.$prefab
    : undefined;
  const asInstance = prefabId === undefined
    ? undefined
    : instanceEntry(world, encoder, { ...pins, id: node.uid, $prefab: prefabId }, node.entity);
  let entry = asInstance ?? plainEntry(encoder, node.uid, node.entity, pins);
  if (node.path === "") entry = withoutRootPosition(entry);
  else if (
    asInstance === undefined && isHierarchyChild(node.entity) && !Object.hasOwn(entry, "transform")
  ) {
    // core.hierarchy derives a plain child's transform; the entry still needs the Component.
    entry = { ...entry, transform: {} } as EntityDocument;
  }
  return localized(world, { ...entry, id: node.id } as EntityDocument, tree);
}

/** The root entry without `transform.position` (instances place the Prefab). */
function withoutRootPosition(entry: EntityDocument): EntityDocument {
  const record = entry as unknown as Record<string, unknown>;
  if (!isRecord(record.transform)) return entry;
  const { position: _position, ...transform } = record.transform;
  return { ...entry, transform } as EntityDocument;
}

/** Rewrites references from live Stable IDs to entry ids inside the tree ("/<id>" outside it). */
function localized(world: World, entry: EntityDocument, tree: readonly TreeNode[]): EntityDocument {
  const rootUid = tree[0].uid;
  const local = new Map(tree.map((node) => [node.uid, node.id]));
  const map = (ref: string): string => {
    if (ref.startsWith("/")) return ref;
    const id = local.get(ref);
    if (id !== undefined) return id;
    if (ref.startsWith(`${rootUid}/`)) return ref.slice(rootUid.length + 1);
    return `/${ref}`;
  };
  const record = entry as unknown as Record<string, unknown>;
  const mapped = mapEntryReferences(world.registry, componentsOf(record), map);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (!isComponentKey(key)) setOwn(out, key, record[key]);
    else if (Object.hasOwn(mapped, key)) setOwn(out, key, mapped[key]);
    else setOwn(out, key, record[key]); // null patches stay null
  }
  if (isRecord(record.$overrides)) {
    const overrides: Record<string, unknown> = {};
    for (const [path, patch] of Object.entries(record.$overrides)) {
      overrides[path] = isRecord(patch)
        ? mapEntryReferences(world.registry, componentsOf(patch), map)
        : patch;
    }
    out.$overrides = overrides;
  }
  return out as EntityDocument;
}

/** Entries in the base document's order, then new ones in tree order; "root" always first. */
function orderLikeBase(
  entries: readonly EntityDocument[],
  base: PrefabDocument | null,
): EntityDocument[] {
  const position = new Map((base?.entities ?? []).map((entry, index) => [entry.id, index]));
  const rank = (entry: EntityDocument, index: number) =>
    entry.id === "root" ? -1 : position.get(entry.id) ?? (position.size + index);
  return entries
    .map((entry, index) => ({ entry, key: rank(entry, index) }))
    .sort((a, b) => a.key - b.key)
    .map((item) => item.entry);
}

/** Current version of every Component the entries use (patches and `$overrides` included). */
function componentVersionsOf(
  world: World,
  base: PrefabDocument | null,
  entries: readonly EntityDocument[],
): Record<string, number> {
  const used = new Set<string>();
  const visit = (map: Readonly<Record<string, unknown>>) => {
    for (const key of Object.keys(map)) if (isComponentKey(key)) used.add(key);
  };
  for (const entry of entries) {
    const record = entry as unknown as Record<string, unknown>;
    visit(record);
    if (isRecord(record.$overrides)) {
      for (const patch of Object.values(record.$overrides)) if (isRecord(patch)) visit(patch);
    }
  }
  const out: Record<string, number> = {};
  for (const name of [...used].sort()) {
    out[name] = world.registry.component(name)?.version ?? base?.componentVersions[name] ?? 1;
  }
  return out;
}

/** True when core.hierarchy derives the Entity's transform from a parent. */
function isHierarchyChild(entity: Entity): boolean {
  return entity.parent !== undefined && entity.parent.entity !== null;
}
