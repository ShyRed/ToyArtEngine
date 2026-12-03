/**
 * Physics streaming helpers (M13 §8.4, PHY-24): `freezeBody` holds a dynamic body still while its
 * Open World Chunk is outside the simulate ring, and `physicsStats` reads the physics counters,
 * including `streamedColliderMs`, the time the last Tick spent creating and removing the colliders
 * of streamed Chunk Entities (the Open World counts it toward its per-Frame budget).
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { PhysicsStats } from "./physics_world.ts";
import type { PhysicsWorldState } from "./physics_world_state.ts";

/**
 * Freezes (asleep, locked, velocities zeroed) or unfreezes a dynamic body. Returns false when the
 * Entity has no dynamic body yet or physics is not ready.
 */
export function freezeBody(world: World, entity: EntityId, frozen: boolean): boolean {
  const state = world.resource("physics") as PhysicsWorldState;
  return state.backend?.setFrozen(entity, frozen) ?? false;
}

/** The physics counters of `world` (the same object as `world.resource("physics").stats`). */
export function physicsStats(world: World): Readonly<PhysicsStats> {
  return world.resource("physics").stats;
}
