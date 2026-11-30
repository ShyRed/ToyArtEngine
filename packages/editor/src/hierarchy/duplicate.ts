/**
 * Duplicate (Ctrl+D, M08 §9): copies the selected Entities and their children as entity
 * documents with new Stable IDs (`allocateStableId`), offset by one snap step on the first
 * moveable axis of the Perspective. References between the copies point at the copies.
 *
 * A copy of a Prefab instance is written as plain Entities (instance provenance is not authored
 * data); "Create Prefab"/instancing flows belong to Prefab editing (§11).
 *
 * @module
 */

import type { EntityId, Perspective, World } from "@toyart/core";
import { type EntityDocument, serializeEntities } from "@toyart/world";
import { entityByUid } from "../commands/entity_values.ts";
import { gizmoAxesFor } from "../gizmos/gizmo_math.ts";
import { MOVE_SNAP_M } from "../gizmos/snapping.ts";
import { allocateStableId } from "../session/world_seams.ts";

/** The entries of the copies (roots first, in selection order) and the new root ids. */
export interface DuplicatePlan {
  readonly entries: readonly EntityDocument[];
  readonly roots: readonly string[];
}

/**
 * Plans a duplicate of `uids` (children included). `reserved` holds the working document's ids
 * and retired ids, which new ids must avoid.
 */
export function planDuplicate(
  world: World,
  uids: readonly string[],
  perspective: Perspective,
  reserved: ReadonlySet<string> = new Set(),
): DuplicatePlan {
  const rootIds = uids.map((uid) => entityByUid(world, uid)?.id).filter((id) => id !== undefined);
  const set = new Set<EntityId>(rootIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const entity of world.entities) {
      const parent = entity.parent?.entity;
      if (parent != null && set.has(parent) && !set.has(entity.id) && entity.uid !== undefined) {
        set.add(entity.id);
        grew = true;
      }
    }
  }
  const { entities } = serializeEntities(world, { purpose: "authored", select: [...set] });
  const taken = new Set(reserved);
  const renamed = new Map<string, string>();
  for (const entry of entities) {
    const segment = entry.id.split("/").pop() ?? entry.id;
    const id = allocateStableId(world, segment.replace(/-\d+$/, ""), taken);
    taken.add(id);
    renamed.set(entry.id, id);
  }
  const axis = gizmoAxesFor(perspective).move[0];
  const rootSet = new Set(uids);
  const entries = entities.map((entry) => {
    const copy = JSON.parse(
      JSON.stringify(entry),
      (_key, value) => typeof value === "string" && renamed.has(value) ? renamed.get(value) : value,
    ) as Record<
      string,
      unknown
    >;
    if (rootSet.has(entry.id)) {
      const transform = (copy.transform ?? {}) as Record<string, unknown>;
      const position = { x: 0, y: 0, z: 0, ...(transform.position as object | undefined) };
      position[axis] += MOVE_SNAP_M;
      copy.transform = { ...transform, position };
    }
    return copy as EntityDocument;
  });
  return {
    entries,
    roots: uids.filter((uid) => renamed.has(uid)).map((uid) => renamed.get(uid)!),
  };
}
