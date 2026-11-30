/**
 * The Entity tree a Prefab save writes (M08 §11): the root by Stable ID and every Entity below it
 * through `parent`, with the entry id each one gets. Internal module.
 *
 * @module
 */

import { coreErrors, type Entity, ENTRY_ID_PATTERN, type World } from "@toyart/core";
import { kebabId } from "../level/level_v1_to_v2.ts";
import type { PrefabDocument } from "./prefab_document.ts";

/** Longest entry id. */
const MAX_ID_LENGTH = 40;

/** One Entity of the tree. */
export interface TreeNode {
  readonly entity: Entity;
  /** Its Stable ID ("" without one). */
  readonly uid: string;
  /** Path below the root: "" for the root, the uid after "<rootUid>/" for its children. */
  readonly path: string;
  /** Entry id in the Prefab document ("root" for the root). */
  readonly id: string;
  /** A Prefab instance root (`prefabInstance.path` ""): written as a `$prefab` entry. */
  readonly instance: boolean;
  /** Below an instance root of the tree: its instance entry covers it. */
  readonly covered: boolean;
}

/**
 * The tree under `rootUid`, root first, then depth-first in EntityId order. TAE1002 when no live
 * Entity has the Stable ID. A root that is an instance of the Prefab being saved (`base.id`) is
 * written as plain Entities, never as an instance of itself.
 */
export function prefabTree(
  world: World,
  rootUid: string,
  base: PrefabDocument | null,
): readonly TreeNode[] {
  const rootId = world.resource("stableIds").get(rootUid);
  const root = rootId === undefined ? undefined : world.get(rootId);
  if (root === undefined) {
    throw coreErrors.entityNotAlive({ entity: -1, operation: `saving Prefab root "${rootUid}"` });
  }
  const children = new Map<number, Entity[]>();
  for (const entity of [...world.entities].sort((a, b) => a.id - b.id)) {
    const parent = entity.parent?.entity;
    if (parent === undefined || parent === null) continue;
    const list = children.get(parent) ?? [];
    list.push(entity);
    children.set(parent, list);
  }
  const used = new Set<string>(["root"]);
  const nodes: TreeNode[] = [];
  const visit = (entity: Entity, covered: boolean): void => {
    const uid = entity.uid?.value ?? "";
    const isRoot = entity === root;
    const path = isRoot ? "" : uid.startsWith(`${rootUid}/`) ? uid.slice(rootUid.length + 1) : uid;
    const prefab = entity.prefabInstance;
    const instance = prefab !== undefined && prefab.path === "" && prefab.unresolved !== true &&
      !(isRoot && prefab.prefab === base?.id);
    nodes.push({
      entity,
      uid,
      path,
      id: isRoot ? "root" : uniqueId(path, used),
      instance,
      covered,
    });
    for (const child of children.get(entity.id) ?? []) visit(child, covered || instance);
  };
  visit(root, false);
  return nodes;
}

/** A valid, unused entry id for a path or Stable ID ("lid", "gear/arm" -> "gear-arm"). */
function uniqueId(path: string, used: Set<string>): string {
  const stem = kebabId(path.replaceAll("/", "-")) || "entity";
  for (let n = 1;; n++) {
    const suffix = n === 1 ? "" : `-${n}`;
    const id = stem.slice(0, MAX_ID_LENGTH - suffix.length).replace(/-+$/, "") + suffix;
    if (!used.has(id) && ENTRY_ID_PATTERN.test(id)) {
      used.add(id);
      return id;
    }
  }
}
