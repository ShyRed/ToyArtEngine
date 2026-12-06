/**
 * World reads the NPC brain shares (M16 contract §9): optional Resources of other kit features
 * (Signals, Flags, the Nav Map), the nearest Player Character, and Entity labels for messages.
 * Allocation-free.
 *
 * Internal to the kit.
 *
 * @module
 */

import type { Entity, EntityId, Query, Vec3, World } from "@toyart/core";

/** True when `world` registered a Resource named `name` (other kit features are optional). */
export function hasResource(world: World, name: string): boolean {
  const resources = world.registry.resources();
  for (let i = 0; i < resources.length; i++) if (resources[i].name === name) return true;
  return false;
}

/** The Resource `name` when registered, else null (for Resources of optional kit features). */
export function optionalResource<T>(world: World, name: string): T | null {
  if (!hasResource(world, name)) return null;
  return (world.resource as (resource: string) => unknown)(name) as T;
}

/** A short label for messages: the Stable ID, else the name, else "Entity <id>". */
export function entityLabel(entity: Entity): string {
  const data = entity as { uid?: { value?: string }; name?: { value?: string } };
  return data.uid?.value || data.name?.value || `Entity ${entity.id}`;
}

/** The nearest Player Character to a point and its distance (Infinity when there is none). */
export interface NearestPlayer {
  entity: EntityId | null;
  distance: number;
  readonly position: Vec3;
}

/** A reusable {@link NearestPlayer}. */
export function createNearestPlayer(): NearestPlayer {
  return { entity: null, distance: Infinity, position: { x: 0, y: 0, z: 0 } };
}

/**
 * Fills `out` with the Player Character (`playerInput` + `transform`, local or remote) nearest to
 * `from` on the XZ plane (ties: lower Entity id).
 */
export function findNearestPlayer(
  players: Query<"playerInput" | "transform">,
  from: Vec3,
  out: NearestPlayer,
): NearestPlayer {
  out.entity = null;
  out.distance = Infinity;
  const entities = players.entities;
  for (let i = 0; i < entities.length; i++) {
    const position = entities[i].transform.position;
    const distance = Math.hypot(position.x - from.x, position.z - from.z);
    if (
      distance < out.distance ||
      (distance === out.distance && out.entity !== null && entities[i].id < out.entity)
    ) {
      out.entity = entities[i].id;
      out.distance = distance;
      out.position.x = position.x;
      out.position.y = position.y;
      out.position.z = position.z;
    }
  }
  return out;
}
