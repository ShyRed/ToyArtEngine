/**
 * World reads the NPC brain shares (M16 contract §9): optional Resources of other kit features
 * (Signals, Flags, the Nav Map), the nearest Player Character, and Entity labels for messages.
 * Allocation-free.
 *
 * Internal to the kit.
 *
 * @module
 */

import type { Entity, EntityId, EntityWith, Query, Vec3, World } from "@toyart/core";
import { isRemotePlayerCharacter } from "../player_characters.ts";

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
 * Fills `out` with the Player Character nearest to `from` on the XZ plane (ties: lower Entity id),
 * local (`players`: `playerInput` + `transform`) or remote (the members of `characters` that are
 * {@link isRemotePlayerCharacter}: default Remote Copies lose `playerInput`).
 */
export function findNearestPlayer(
  players: Query<"playerInput" | "transform">,
  characters: Query<"characterState" | "transform">,
  from: Vec3,
  out: NearestPlayer,
): NearestPlayer {
  out.entity = null;
  out.distance = Infinity;
  const entities = players.entities;
  for (let i = 0; i < entities.length; i++) consider(entities[i], from, out);
  const remotes = characters.entities;
  for (let i = 0; i < remotes.length; i++) {
    if (isRemotePlayerCharacter(remotes[i])) consider(remotes[i], from, out);
  }
  return out;
}

/** Keeps `entity` in `out` when it is nearer (or as near with a lower id). */
function consider(entity: EntityWith<"transform">, from: Vec3, out: NearestPlayer): void {
  const position = entity.transform.position;
  const distance = Math.hypot(position.x - from.x, position.z - from.z);
  if (
    distance < out.distance ||
    (distance === out.distance && out.entity !== null && entity.id < out.entity)
  ) {
    out.entity = entity.id;
    out.distance = distance;
    out.position.x = position.x;
    out.position.y = position.y;
    out.position.z = position.z;
  }
}
