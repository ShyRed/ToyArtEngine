/**
 * System `kitEnemies.patrol` (M16 contract §12; tick, before physics; only for Entities the kit
 * simulates here): walks between `home + pointA` and `home + pointB` by writing
 * `characterIntent.move` (`patrol.speed` of the controller's max speed) along the controller's
 * run axis (X in platformer mode, the XZ plane otherwise; `moveYawDeg` 0 = world axes). Home is
 * where the Entity was when first seen. It turns on reaching a point, at a ledge (a down ray from
 * 0.6 m ahead of the feet finds no ground within 1.2 m) and at a wall (`characterState.wallSide`
 * on the moving side, or a 0.4 m forward ray hits the `world` layer); the rays need the physics
 * World, so without it only the points turn it. With `chaseRangeM` > 0 a Player Character within
 * range on the same lane is chased at `chaseSpeed` (stopping at ledges). Allocation-free in steady
 * state (PERF-05).
 *
 * @module
 */

import { defineSystem, type EntityId, type EntityWith, type Vec3, type World } from "@toyart/core";
import type { CollisionLayer, PhysicsWorld } from "@toyart/physics";
import { kitSimulatesHere } from "../kit_simulates_here.ts";
import { enemiesRuntimeOf } from "./enemies_state.ts";
import { isRemotePlayerCharacter } from "../player_characters.ts";
import { pruneDespawnedEvery } from "../prune_despawned.ts";
import { scratchVec3 } from "../combat/scratch_vec3.ts";

/** Distance to a patrol point that counts as reached (m). */
export const PATROL_ARRIVE_M = 0.1;
/** Ledge probe: how far ahead of the feet (m) and how deep (m). */
export const LEDGE_AHEAD_M = 0.6;
export const LEDGE_DEPTH_M = 1.2;
/** Wall probe beyond the body radius (m). */
export const WALL_AHEAD_M = 0.4;
/** Same lane for a platformer chase: |Δz| and |Δy| at most these (m). */
export const CHASE_LANE_Z_M = 0.75;
export const CHASE_LANE_Y_M = 2;

type Patroller = EntityWith<"patrol" | "transform" | "characterIntent">;
type Player = EntityWith<"transform">;

const origin: Vec3 = scratchVec3();
const direction: Vec3 = scratchVec3();
const DOWN: Vec3 = /* @__PURE__ */ Object.freeze({ x: 0, y: -1, z: 0 });
/** Raycast options, reused (the excluded Entity changes per call). */
const wallOptions: { layers: readonly CollisionLayer[]; exclude: EntityId } = {
  layers: ["world"],
  exclude: 0 as EntityId,
};
const ledgeOptions: { exclude: EntityId } = { exclude: 0 as EntityId };
/**
 * Steering of the current Entity, reused: wish direction x and z, distance to the aim point and
 * speed. Numbers pass through this array rather than through returns and arguments, so V8 never
 * boxes a fractional result (PERF-05).
 */
const wish = new Float64Array(4);
const DISTANCE = 2;
const SPEED = 3;

/** System `kitEnemies.patrol`. */
export const patrolSystem = defineSystem({
  phase: "tick",
  queries: {
    patrollers: { with: ["patrol", "transform", "characterIntent"] },
    players: { with: ["playerInput", "transform"] },
    characters: { with: ["characterState", "transform"] }, // Remote Copies of Characters
  },
  doc:
    "Walks patrol Entities between their two points, turning at points, ledges and walls, and chases a Player Character in range.",
  run(world, ctx) {
    const runtime = enemiesRuntimeOf(world);
    const homes = runtime.homes;
    // Patrollers despawned by a Level load or Game code leave their homes behind.
    pruneDespawnedEvery(world, homes, runtime, ctx.time.tick);
    const patrollers = ctx.queries.patrollers.entities;
    if (patrollers.length === 0) return;
    const physics = physicsOf(world);
    const players = ctx.queries.players.entities;
    for (let i = 0; i < patrollers.length; i++) {
      const entity = patrollers[i];
      if (!kitSimulatesHere(world, entity.id)) continue;
      const position = entity.transform.position;
      let home = homes.get(entity.id);
      if (home === undefined) {
        home = scratchVec3(position.x, position.y, position.z);
        homes.set(entity.id, home);
      }
      const planar = entity.characterController !== undefined &&
        entity.characterController.movement.mode !== "platformer";
      steerPatrol(entity, home, planar);
      const chased = nearestChased(entity, players, ctx.queries.characters.entities, planar);
      if (chased !== null) {
        aim(position, chased.transform.position, planar);
        wish[SPEED] = entity.patrol.chaseSpeed;
      }
      if (physics !== null && wish[SPEED] > 0 && blockedAhead(physics, entity)) {
        if (chased !== null) wish[SPEED] = 0; // a chase stops at the edge
        else {
          entity.patrol.direction = -entity.patrol.direction;
          steerPatrol(entity, home, planar);
        }
      }
      writeIntent(entity, planar);
    }
  },
});

/** Aims `wish` at the current patrol point (turning at it) and sets its speed. */
function steerPatrol(entity: Patroller, home: Readonly<Vec3>, planar: boolean): void {
  const patrol = entity.patrol;
  if (patrol.direction === 0) patrol.direction = 1;
  for (let attempt = 0; attempt < 2; attempt++) {
    const point = patrol.direction > 0 ? patrol.pointB : patrol.pointA;
    origin.x = home.x + point.x;
    origin.y = home.y + point.y;
    origin.z = home.z + point.z;
    aim(entity.transform.position, origin, planar);
    if (wish[DISTANCE] > PATROL_ARRIVE_M) {
      wish[SPEED] = patrol.speed;
      return;
    }
    patrol.direction = -patrol.direction;
  }
  wish[SPEED] = 0;
}

/** Points `wish` from `from` toward `to` (X only unless planar) and stores the distance. */
function aim(from: Readonly<Vec3>, to: Readonly<Vec3>, planar: boolean): void {
  const dx = to.x - from.x;
  const dz = planar ? to.z - from.z : 0;
  const distance = Math.sqrt(dx * dx + dz * dz);
  wish[0] = distance === 0 ? 0 : dx / distance;
  wish[1] = distance === 0 ? 0 : dz / distance;
  wish[DISTANCE] = distance;
}

/**
 * The nearest Player Character within `chaseRangeM` (same lane in platformer mode), or null: a
 * local one from `players`, or a Remote Copy of another Player's Character from `characters`.
 */
function nearestChased(
  entity: Patroller,
  players: readonly Player[],
  characters: readonly Player[],
  planar: boolean,
): Player | null {
  const range = entity.patrol.chaseRangeM;
  if (range <= 0) return null;
  const from = entity.transform.position;
  let best: Player | null = null;
  let bestSq = range * range;
  const count = players.length + characters.length;
  for (let p = 0; p < count; p++) {
    const local = p < players.length;
    const candidate = local ? players[p] : characters[p - players.length];
    if (!local && !isRemotePlayerCharacter(candidate)) continue;
    const at = candidate.transform.position;
    const dx = at.x - from.x;
    const dy = at.y - from.y;
    const dz = at.z - from.z;
    if (!planar && (Math.abs(dz) > CHASE_LANE_Z_M || Math.abs(dy) > CHASE_LANE_Y_M)) continue;
    const distanceSq = planar ? dx * dx + dz * dz : dx * dx;
    if (distanceSq <= bestSq) {
      best = candidate;
      bestSq = distanceSq;
    }
  }
  return best;
}

/** A ledge or a wall in the `wish` direction. */
function blockedAhead(physics: PhysicsWorld, entity: Patroller): boolean {
  if (wish[0] === 0 && wish[1] === 0) return false;
  const patrol = entity.patrol;
  const position = entity.transform.position;
  const state = entity.characterState;
  if (
    patrol.turnAtWalls && state !== undefined && state.wallSide !== 0 &&
    Math.sign(wish[0]) === state.wallSide
  ) {
    return true;
  }
  const radius = entity.characterController?.radius ?? 0.3;
  const halfHeight = (entity.characterController?.height ?? 1) / 2;
  direction.x = wish[0];
  direction.y = 0;
  direction.z = wish[1];
  if (
    patrol.turnAtWalls &&
    physics.raycast(position, direction, radius + WALL_AHEAD_M, wallQuery(entity)) !== null
  ) {
    return true;
  }
  // A ledge only counts under a standing body (an airborne patroller would flip every Tick).
  if (!patrol.turnAtLedges || (state !== undefined && !state.grounded)) return false;
  origin.x = position.x + wish[0] * LEDGE_AHEAD_M;
  origin.y = position.y - halfHeight + 0.05;
  origin.z = position.z + wish[1] * LEDGE_AHEAD_M;
  ledgeOptions.exclude = entity.id;
  return physics.raycast(origin, DOWN, LEDGE_DEPTH_M + 0.05, ledgeOptions) === null;
}

/** The wall probe's options for `entity` (reused object). */
function wallQuery(entity: Patroller): typeof wallOptions {
  wallOptions.exclude = entity.id;
  return wallOptions;
}

/** Writes `wish × speed` into the intent (only changed values). */
function writeIntent(entity: Patroller, planar: boolean): void {
  const intent = entity.characterIntent;
  const speed = wish[SPEED];
  const x = wish[0] * speed;
  const y = planar ? -wish[1] * speed : 0;
  if (intent.move.x !== x) intent.move.x = x;
  if (intent.move.y !== y) intent.move.y = y;
  if (planar && intent.moveYawDeg !== 0) intent.moveYawDeg = 0;
}

/** The physics World when it is registered and ready, else null. */
function physicsOf(world: World): PhysicsWorld | null {
  const resources = world.registry.resources();
  for (let i = 0; i < resources.length; i++) {
    if (resources[i].name !== "physics") continue;
    const physics = world.resource("physics");
    return physics.ready ? physics : null;
  }
  return null;
}
