/**
 * Toy boxes: `E` (Action `interact`) grabs the nearest `toyBox` within {@link GRAB_RANGE_M} and
 * carries it {@link CARRY_DISTANCE_M} in front of the Player Character; `E` again puts it down, `Q`
 * (Action `throwToy`) throws it at {@link THROW_SPEED} forward.
 *
 * In a Room a box is a networked Entity (`networked { delegated, transferable, persist }`): only
 * its Owner simulates it. Grabbing asks the server for ownership (`game.room.requestOwnership`);
 * the server grants the first request and refuses the others (held by another Player, too far,
 * cooldown), so two Players never carry the same box. Putting down or throwing releases it again
 * (`game.room.releaseOwnership`) a few Ticks later, after the owned update with the throw's
 * velocity went out, so the next Owner continues the throw. Offline the box is grabbed at once.
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  defineResource,
  defineSystem,
  type EntityId,
  quat,
  type ResourceData,
  type World,
} from "@toyart/engine";
import { joinedRoom, warnFailed } from "./online.ts";

/** Grab reach from the Player Character's centre to the box's centre, in metres. */
export const GRAB_RANGE_M = 2;
/** Where a carried box hangs: this far in front of the Player Character, in metres. */
export const CARRY_DISTANCE_M = 1;
/** How high a carried box hangs above the Player Character's centre, in metres. */
export const CARRY_HEIGHT_M = 0.3;
/** Speed of a throw, forward, in metres per second. */
export const THROW_SPEED = 6;
/** How strongly a carried box is pulled to its carry point (1/s). */
const CARRY_PULL = 12;
/** Ticks between a drop or throw and the ownership release (the owned update goes out first). */
const RELEASE_DELAY_TICKS = 3;

/** "toyBox": a box the Player can grab, carry and throw. */
export const ToyBox = defineComponent("toyBox", {
  doc:
    "A toy box the Player can grab (E), carry, put down (E) and throw (Q). Needs a dynamic body.",
  fields: {},
});

/** Resource "carry": what the Player carries and what it is about to release. */
export const Carry = defineResource("carry", {
  doc: "The toy box the Player carries (or null), a grab waiting for the server, pending releases.",
  create: () => ({
    held: null as EntityId | null,
    /** A requestOwnership call is running. */
    grabbing: false,
    /** Boxes to release once their countdown reaches 0. */
    releases: [] as { entity: EntityId; ticks: number }[],
  }),
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    toyBox: ComponentData<typeof ToyBox>;
  }
  interface ResourceTypes {
    carry: ResourceData<typeof Carry>;
  }
}

/** The Player Character (the Entity with `playerInput`), or undefined. */
function playerOf(world: World) {
  return world.query({ with: ["playerInput", "transform"] }).entities[0];
}

/** The nearest toy box within {@link GRAB_RANGE_M} of the Player Character, or null. */
export function nearestBox(world: World): EntityId | null {
  const player = playerOf(world);
  if (player === undefined) return null;
  let best: EntityId | null = null;
  let bestSq = GRAB_RANGE_M * GRAB_RANGE_M;
  for (const box of world.query({ with: ["toyBox", "transform"] }).entities) {
    const dx = box.transform.position.x - player.transform.position.x;
    const dy = box.transform.position.y - player.transform.position.y;
    const dz = box.transform.position.z - player.transform.position.z;
    const distanceSq = dx * dx + dy * dy + dz * dz;
    if (distanceSq <= bestSq) {
      best = box.id;
      bestSq = distanceSq;
    }
  }
  return best;
}

/** Tick: grab, carry, put down and throw toy boxes. */
export const carryToys = defineSystem({
  doc:
    "E grabs the nearest toy box (ownership in a Room), carries it in front, E puts it down, Q throws it.",
  run(world, { dt }) {
    const carry = world.resource("carry");
    countDownReleases(world);
    const input = world.resource("input");
    if (carry.held !== null && !stillCarried(world, carry.held)) carry.held = null;
    if (carry.held === null) {
      if (input.pressed("interact")) grab(world);
      return;
    }
    if (input.pressed("throwToy")) return letGo(world, THROW_SPEED);
    if (input.pressed("interact")) return letGo(world, 0);
    pullToCarryPoint(world, carry.held, dt);
  },
});

/** False once the box is gone or another Player took it (it became a remote copy). */
function stillCarried(world: World, entity: EntityId): boolean {
  const box = world.get(entity);
  return box?.rigidBody !== undefined && box.netRemote === undefined;
}

function grab(world: World): void {
  const carry = world.resource("carry");
  const box = nearestBox(world);
  if (box === null || carry.grabbing) return;
  const online = joinedRoom(world);
  if (online === null) {
    carry.held = box;
    return;
  }
  carry.grabbing = true;
  online.room.requestOwnership(box).then(
    (granted) => {
      carry.grabbing = false;
      if (granted && world.get(box) !== undefined) carry.held = box;
    },
    (error) => {
      carry.grabbing = false;
      warnFailed(world, "Grabbing the toy box failed", error);
    },
  );
}

/** Puts the carried box down (speed 0) or throws it forward; in a Room releases it shortly after. */
function letGo(world: World, speed: number): void {
  const carry = world.resource("carry");
  const box = carry.held === null ? undefined : world.get(carry.held);
  const player = playerOf(world);
  carry.held = null;
  if (box?.rigidBody === undefined || player === undefined) return;
  const yaw = quat.yawOf(player.transform.rotation);
  box.rigidBody.velocity.x = -Math.sin(yaw) * speed;
  box.rigidBody.velocity.y = speed > 0 ? 1.5 : 0;
  box.rigidBody.velocity.z = -Math.cos(yaw) * speed;
  if (joinedRoom(world) !== null) {
    carry.releases.push({ entity: box.id, ticks: RELEASE_DELAY_TICKS });
  }
}

/** Releases the boxes whose countdown ended (unless the Player grabbed them again meanwhile). */
function countDownReleases(world: World): void {
  const carry = world.resource("carry");
  for (let i = carry.releases.length - 1; i >= 0; i--) {
    const release = carry.releases[i];
    release.ticks -= 1;
    if (release.ticks > 0) continue;
    carry.releases.splice(i, 1);
    const online = joinedRoom(world);
    if (
      online === null || carry.held === release.entity || world.get(release.entity) === undefined
    ) {
      continue;
    }
    online.room.releaseOwnership(release.entity).catch((error) =>
      warnFailed(world, "Releasing the toy box failed", error)
    );
  }
}

/** Steers the carried box to its carry point in front of the Player Character. */
function pullToCarryPoint(world: World, entity: EntityId, dt: number): void {
  const box = world.get(entity);
  const player = playerOf(world);
  if (box?.rigidBody === undefined || box.transform === undefined || player === undefined) return;
  const yaw = quat.yawOf(player.transform.rotation);
  const at = player.transform.position;
  const pull = Math.min(CARRY_PULL, 1 / Math.max(dt, 1e-6));
  box.rigidBody.velocity.x = (at.x - Math.sin(yaw) * CARRY_DISTANCE_M - box.transform.position.x) *
    pull;
  box.rigidBody.velocity.y = (at.y + CARRY_HEIGHT_M - box.transform.position.y) * pull;
  box.rigidBody.velocity.z = (at.z - Math.cos(yaw) * CARRY_DISTANCE_M - box.transform.position.z) *
    pull;
  box.rigidBody.angularVelocity.x = 0;
  box.rigidBody.angularVelocity.y = 0;
  box.rigidBody.angularVelocity.z = 0;
}
