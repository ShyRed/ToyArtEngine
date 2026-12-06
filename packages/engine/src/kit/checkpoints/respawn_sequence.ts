/**
 * Starting and finishing a respawn (M16 contract §6): where an Entity respawns (its checkpoint
 * position + `respawnOffset`, else the Level spawn point), the co-op shortcut (with two or more
 * Local Players, `respawnNearGroup` puts the Character beside the group at once and skips the
 * fade), and the teleport that ends the `hold` stage (health restored, `respawned` emitted).
 *
 * @module
 */

import type { Entity, EntityId, Vec3, World } from "@toyart/core";
import { teleport } from "@toyart/physics";
import { findSpawnPoint } from "@toyart/world";
import { respawnNearGroup } from "../../local_coop/respawn_near_group.ts";
import type { RespawnState } from "./respawn_state.ts";
import { scratchVec3 } from "../combat/scratch_vec3.ts";

/** Reused respawn target. */
const target: Vec3 = scratchVec3();

/**
 * Starts the respawn of `entity` (Tick phases): beside the group in co-op when that works,
 * otherwise a sequence from the `fadeOut` stage. `held` is the hold position after a fall-out.
 * Does nothing while a respawn of the Entity runs.
 */
export function startRespawn(
  world: World,
  state: RespawnState,
  entity: Entity,
  tick: number,
  held: Vec3 | null,
): void {
  if (state.sequences.has(entity.id)) return;
  const slot = entity.playerInput?.slot;
  if (
    slot !== undefined && world.resource("localPlayers").count >= 2 &&
    respawnNearGroup(world, entity.id)
  ) {
    finishRespawn(world, entity, null);
    return;
  }
  state.sequences.set(entity.id, {
    stage: "fadeOut",
    stageStart: tick,
    stageEnd: tick + state.fadeOutTicks,
    fade: slot === 0,
    held,
  });
}

/** Teleports `entity` to its respawn point (checkpoint, else Level spawn point), then finishes. */
export function teleportToRespawn(world: World, entity: Entity): void {
  const checkpoint = checkpointOf(world, entity);
  if (checkpoint !== null) {
    const position = checkpoint.transform!.position;
    const offset = checkpoint.checkpoint!.respawnOffset;
    target.x = position.x + offset.x;
    target.y = position.y + offset.y;
    target.z = position.z + offset.z;
    teleport(world, entity.id, target);
  } else if (levelSpawnPosition(world, target)) {
    teleport(world, entity.id, target);
  }
  finishRespawn(world, entity, checkpoint === null ? null : checkpoint.id);
}

/** Restores health (with `restoreHealth`) and emits `respawned`. */
function finishRespawn(world: World, entity: Entity, checkpoint: EntityId | null): void {
  const health = entity.health;
  if (health !== undefined && entity.respawner?.restoreHealth !== false) {
    health.current = health.max;
  }
  world.events.emit("respawned", { entity: entity.id, checkpoint });
}

/** The live checkpoint Entity the respawner last reached, or null. */
export function checkpointOf(world: World, entity: Entity): Entity | null {
  const id = entity.respawner?.checkpoint ?? null;
  if (id === null) return null;
  const checkpoint = world.get(id);
  return checkpoint?.checkpoint !== undefined && checkpoint.transform !== undefined
    ? checkpoint
    : null;
}

/** Writes the current Level's spawn point position into `out`; false without one. */
function levelSpawnPosition(world: World, out: Vec3): boolean {
  const control = world.resource("level");
  // LevelControlState knows the spawn point the current Level was loaded with.
  const current = (control as unknown as { currentSpawnPoint?: unknown }).currentSpawnPoint;
  const name = typeof current === "string"
    ? current
    : control.document?.settings?.spawnPoint ?? "default";
  const point = findSpawnPoint(world, name);
  const position = point === null ? undefined : world.get(point)?.transform?.position;
  if (position === undefined) return false;
  out.x = position.x;
  out.y = position.y;
  out.z = position.z;
  return true;
}
