/**
 * `ownershipOf` (M10 contract §12.3): the local owner relation of an Entity, read from the
 * replication Components. A replicated Entity (`netEntity`) is "remote" while it carries `netRemote`
 * and "local" otherwise; an Entity without `netEntity` (or no longer alive) is "none" (offline, or
 * not replicated).
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";

/** The local owner relation of an Entity: "local", "remote" (another Player or the server), or "none" (not replicated). */
export function ownershipOf(world: World, entity: EntityId): "local" | "remote" | "none" {
  const live = world.get(entity);
  if (live === undefined || !world.has(live, "netEntity")) return "none";
  return world.has(live, "netRemote") ? "remote" : "local";
}
