/**
 * Bumps: walking into a toy box or car that another Player simulates (a remote copy, `netRemote`)
 * cannot move it here, because only its Owner simulates it. So the client sends the Entity message
 * `Bump` (a push in metres per second) to the toy; the server checks it (`Server/Rules/BumpHandler.cs`
 * drops pushes over 5 m/s) and routes it to the Owner, whose {@link applyBump} pushes a box or turns
 * a car around. Offline (and for toys this client owns) physics pushes them directly.
 *
 * @module
 */

import {
  defineResource,
  defineSystem,
  type EntityId,
  type ResourceData,
  type World,
} from "@toyart/engine";
import { Bump, type BumpMessage } from "./generated/game_protocol.g.ts";
import { joinedRoom } from "./online.ts";

/** The Player Character bumps a toy whose centre is this close (m). */
export const BUMP_RANGE_M = 0.9;
/** The strongest push sent (m/s); the server drops anything over 5 m/s. */
export const MAX_PUSH = 3;
/** Seconds between two bumps. */
const BUMP_COOLDOWN_S = 0.5;
/** Slower Player Characters do not bump (m/s). */
const MIN_BUMP_SPEED = 0.5;

/** Resource "bumps": time until the next bump may be sent. */
export const Bumps = defineResource("bumps", {
  doc: "Seconds until the Player Character may bump another Player's toy again.",
  create: () => ({ cooldown: 0 }),
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    bumps: ResourceData<typeof Bumps>;
  }
}

/** Tick: in a Room, moving into another Player's toy box or car sends it a `Bump`. */
export const bumpToys = defineSystem({
  doc: "In a Room, walking into a toy another Player simulates sends it the Entity message Bump.",
  run(world, { dt }) {
    const bumps = world.resource("bumps");
    bumps.cooldown = Math.max(0, bumps.cooldown - dt);
    const online = joinedRoom(world);
    if (online === null || bumps.cooldown > 0) return;
    const player = world.query({ with: ["playerInput", "transform", "characterState"] })
      .entities[0];
    if (player === undefined) return;
    const velocity = player.characterState.velocity;
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed < MIN_BUMP_SPEED) return;
    const target = remoteToyNear(world, player.transform.position);
    if (target === null) return;
    const scale = Math.min(speed, MAX_PUSH) / speed;
    const push: BumpMessage = { x: velocity.x * scale, z: velocity.z * scale };
    online.room.sendEntityMessage(target, Bump, push);
    bumps.cooldown = BUMP_COOLDOWN_S;
  },
});

/** A remote toy box or car within {@link BUMP_RANGE_M} of `at`, or null. */
function remoteToyNear(world: World, at: { x: number; z: number }): EntityId | null {
  // Only remote copies: another Player simulates them, so only a message can move them.
  for (const toy of world.query({ with: ["transform", "networked"] }).entities) {
    if (toy.netRemote === undefined || toy.netEntity === undefined) continue;
    if (toy.toyBox === undefined && toy.toyCar === undefined) continue;
    const dx = toy.transform.position.x - at.x;
    const dz = toy.transform.position.z - at.z;
    if (dx * dx + dz * dz <= BUMP_RANGE_M * BUMP_RANGE_M) return toy.id;
  }
  return null;
}

/** The Owner's side of a `Bump`: a box gets the push added to its velocity, a car turns around. */
export function applyBump(world: World, entity: EntityId, push: BumpMessage): void {
  const toy = world.get(entity);
  if (toy === undefined) return;
  if (toy.toyCar !== undefined) {
    toy.toyCar.speed = -toy.toyCar.speed;
    return;
  }
  if (toy.toyBox === undefined || toy.rigidBody === undefined) return;
  toy.rigidBody.velocity.x += push.x;
  toy.rigidBody.velocity.z += push.z;
}
