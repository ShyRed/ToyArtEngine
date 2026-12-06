/**
 * Hiding and showing a collectible (M16 contract §5): while the kit waits for the server's answer
 * or a local respawn, the collectible gets `hidden` and its collider is removed (stashed), so it is
 * neither drawn nor touched; showing it again restores both. The offline item tally lives in the
 * `kitItems` Resource (owned by the items feature), reached through {@link addToLocalTally}.
 *
 * @module
 */

import type { Entity, World } from "@toyart/core";
import type { CollectibleRecord } from "./pickups_state.ts";
import { release } from "./magnet_system.ts";

/** Hides a collectible and stashes its collider. */
export function hideCollectible(world: World, entity: Entity, record: CollectibleRecord): void {
  if (record.inactive) return;
  record.inactive = true;
  release(entity as Entity & { transform: NonNullable<Entity["transform"]> }, record);
  if (entity.hidden === undefined) world.add(entity, "hidden");
  const collider = entity.collider;
  if (collider !== undefined) {
    record.stashedCollider = structuredClone(collider);
    world.remove(entity, "collider");
  }
}

/** Shows a hidden collectible again with its collider. */
export function showCollectible(world: World, entity: Entity, record: CollectibleRecord): void {
  if (!record.inactive) return;
  record.inactive = false;
  record.respawnTick = -1;
  if (entity.hidden !== undefined) world.remove(entity, "hidden");
  if (record.stashedCollider !== null) {
    world.add(entity, "collider", record.stashedCollider);
    record.stashedCollider = null;
  }
}

/** The part of the `kitItems` Resource the offline collect writes. */
interface LocalTally {
  addLocal(itemId: string, count: number): void;
}

/**
 * Adds a collected item to the offline tally of `kitItems` (§3.5) when the items feature provides
 * `addLocal`; without it the collect still happens (the `itemCollected` event carries the item).
 */
export function addToLocalTally(world: World, item: string, count: number): void {
  if (!world.registry.resources().some((resource) => resource.name === "kitItems")) return;
  const items = world.resource("kitItems" as never) as Partial<LocalTally> | undefined;
  if (typeof items?.addLocal === "function") items.addLocal(item, count);
}
