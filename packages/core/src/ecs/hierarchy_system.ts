/**
 * `core.hierarchy` (postTick, label `transformHierarchy`): writes each child's `transform` from its
 * parent's `transform` and the local offsets in `parent`, parents before children (§3.10).
 *
 * The depth order is cached per World. It is rebuilt when an Entity joins or leaves the
 * `parent`+`transform` query, or when a cached `parent.entity` value differs from the current one
 * (checked every Tick, allocation-free). A parent loop throws TAE1006. A `parent.entity` that is
 * null, dead, or has no `transform` leaves the child's transform untouched.
 *
 * Composition, with P the parent's transform and L the local offsets:
 * `position = P.position + P.rotation * (P.scale ⊙ L.position)`,
 * `rotation = P.rotation * L.rotation`, `scale = P.scale ⊙ L.scale`.
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import { quat } from "../math/quat.ts";
import { vec3 } from "../math/vec3.ts";
import { defineSystem } from "../schedule/system.ts";
import type { Entity, EntityWith } from "./entity.ts";
import type { Query } from "./query.ts";
import type { Vec3 } from "./schema.ts";
import type { World } from "./world.ts";

/** A child the System writes. */
type Child = EntityWith<"parent" | "transform">;

/** Cached depth order for one World. */
interface HierarchyOrder {
  /** Children, parents before children (depth, then id). */
  children: Child[];
  /** `parent.entity` of `children[i]` when the order was built. */
  parentIds: (number | null)[];
  /** Set by query hooks when membership changes. */
  dirty: boolean;
}

/** One cache per World: the System definition is module-level and shared between Games. */
const orders = new WeakMap<World, HierarchyOrder>();
/** Scratch vector; the System runs synchronously, so one per process is enough. */
const scratch: Vec3 = { x: 0, y: 0, z: 0 };

/** The hierarchy System; corePlugin registers it under the key `hierarchy`. */
export const hierarchySystem = defineSystem({
  phase: "postTick",
  doc: "Computes child transforms from their parent's transform and local offsets.",
  labels: ["transformHierarchy"],
  queries: { children: { with: ["parent", "transform"] } },
  run(world, ctx) {
    runHierarchy(world, ctx.queries.children);
  },
});

/**
 * The `core.hierarchy` body, callable outside phases (M04 §2): writes every child's `transform`
 * from its parent's, parents before children. Spawners of entity documents call it once after
 * spawning, so children stand at their final World Positions before the next Tick. Inside a phase
 * pending spawns are not visible yet; leave them to `core.hierarchy`.
 */
export function applyHierarchy(world: World): void {
  runHierarchy(world, world.query({ with: ["parent", "transform"] }));
}

/** Shared by the System and applyHierarchy (the same cached Query and order per World). */
function runHierarchy(world: World, query: Query<"parent" | "transform">): void {
  const order = orderFor(world, query);
  if (order.dirty || parentsChanged(order)) rebuild(world, query, order);
  const children = order.children;
  for (let i = 0; i < children.length; i++) applyParent(world, children[i]);
}

/** The World's cached order, created (dirty, with membership hooks) on first use. */
function orderFor(world: World, query: Query<"parent" | "transform">): HierarchyOrder {
  let order = orders.get(world);
  if (order === undefined) {
    const created: HierarchyOrder = { children: [], parentIds: [], dirty: true };
    query.onEntityAdded(() => created.dirty = true, { existing: "skip" });
    query.onEntityRemoved(() => created.dirty = true);
    orders.set(world, created);
    order = created;
  }
  return order;
}

/** True when some cached child now points at a different parent. */
function parentsChanged(order: HierarchyOrder): boolean {
  const children = order.children;
  for (let i = 0; i < children.length; i++) {
    if (children[i].parent.entity !== order.parentIds[i]) return true;
  }
  return false;
}

/** Recompute the depth order; TAE1006 on a parent loop. */
function rebuild(world: World, query: Query<"parent" | "transform">, order: HierarchyOrder): void {
  const depths = new Map<number, number>();
  const visiting: number[] = [];

  const depthOf = (child: Child): number => {
    const known = depths.get(child.id);
    if (known !== undefined) return known;
    const loopStart = visiting.indexOf(child.id);
    if (loopStart !== -1) {
      throw coreErrors.parentCycle({ entities: [...visiting.slice(loopStart), child.id] });
    }
    visiting.push(child.id);
    const parentId = child.parent.entity;
    const parent: Entity | undefined = parentId === null ? undefined : world.get(parentId);
    // A parent that is itself a child sits one level deeper than its own parent.
    const depth = parent !== undefined && query.has(parent) ? depthOf(parent as Child) + 1 : 0;
    visiting.pop();
    depths.set(child.id, depth);
    return depth;
  };

  for (const child of query.entities) depthOf(child);
  const children = [...query.entities].sort((a, b) =>
    (depths.get(a.id) ?? 0) - (depths.get(b.id) ?? 0) || a.id - b.id
  );
  order.children = children;
  order.parentIds = children.map((child) => child.parent.entity);
  order.dirty = false;
}

/** Overwrite one child's transform from its parent's; leaves it untouched without a usable parent. */
function applyParent(world: World, child: Child): void {
  const local = child.parent;
  if (local.entity === null) return;
  const parentTransform = world.get(local.entity)?.transform;
  if (parentTransform === undefined) return;
  const transform = child.transform;
  const parentScale = parentTransform.scale;
  vec3.set(
    scratch,
    parentScale.x * local.position.x,
    parentScale.y * local.position.y,
    parentScale.z * local.position.z,
  );
  vec3.applyQuat(scratch, scratch, parentTransform.rotation);
  vec3.add(transform.position, parentTransform.position, scratch);
  quat.multiply(transform.rotation, parentTransform.rotation, local.rotation);
  vec3.set(
    transform.scale,
    parentScale.x * local.scale.x,
    parentScale.y * local.scale.y,
    parentScale.z * local.scale.z,
  );
}
