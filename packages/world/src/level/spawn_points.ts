/**
 * Spawn Points (WLD-14, M04 §6.7): find a named Spawn Point and place every atSpawnPoint Entity
 * there. World reads no input or physics Component here: only the `atSpawnPoint` marker decides.
 *
 * @module
 */

import { type EntityId, getLogger, type World } from "@toyart/core";
import { worldErrors } from "../world_errors.ts";

const levelLog = getLogger("level");

/** Live Entity with spawnPoint.name === name (lowest EntityId), or null. */
export function findSpawnPoint(world: World, name: string): EntityId | null {
  let found: EntityId | null = null;
  for (const entity of world.entities) {
    if (entity.spawnPoint?.name !== name) continue;
    if (found === null || entity.id < found) found = entity.id;
  }
  return found;
}

/**
 * Writes the Spawn Point's World Position and rotation into the `transform` of every Entity with
 * `atSpawnPoint` (several Entities share the point; spreading them is game code). Returns how many
 * moved; 0 and TAE7306 (warning, unless name is "default") when no Spawn Point has the name. Called
 * outside phases during the switch, before physics.settle(), so freshly spawned bodies start there
 * with zero velocity.
 */
export function placeAtSpawnPoint(world: World, name: string): number {
  const point = findSpawnPoint(world, name);
  const source = point === null ? undefined : world.get(point)?.transform;
  if (source === undefined) {
    if (name !== "default") {
      const level = world.resource("level").current ?? "?";
      levelLog.warn(worldErrors.unknownSpawnPoint({ level, spawnPoint: name }));
    }
    return 0;
  }
  let moved = 0;
  for (const entity of world.entities) {
    if (entity.atSpawnPoint === undefined || entity.id === point) continue;
    world.add(entity, "transform", {
      ...(entity.transform ?? {}),
      position: { ...source.position },
      rotation: { ...source.rotation },
    });
    moved++;
  }
  return moved;
}

/**
 * Internal (M08 §13.1 kill plane, §13.3 Level Scripts): writes the Spawn Point's position and
 * rotation into one Entity's `transform` in place (allowed inside a phase). Returns false when no
 * Spawn Point has the name or the Entity has no `transform`.
 */
export function moveToSpawnPoint(world: World, entity: EntityId, name: string): boolean {
  const point = findSpawnPoint(world, name);
  const source = point === null ? undefined : world.get(point)?.transform;
  const target = world.get(entity)?.transform;
  if (source === undefined || target === undefined || point === entity) return false;
  target.position.x = source.position.x;
  target.position.y = source.position.y;
  target.position.z = source.position.z;
  target.rotation.x = source.rotation.x;
  target.rotation.y = source.rotation.y;
  target.rotation.z = source.rotation.z;
  target.rotation.w = source.rotation.w;
  return true;
}
