/**
 * Stalls (M13 §8.5, WLD-17), the spawn hold and the bounds' soft border (WLD-18), System
 * `engine.openWorldHold` (`postTick`, after the physics writeback): every locally simulated Entity
 * with a dynamic body or a Character Controller whose new position lies in a neighbouring Chunk
 * without colliders goes back to its last position inside a Chunk with colliders, clamped 0.05 m
 * inside the shared border, and loses the velocity component toward the missing Chunk (a soft
 * wall, never a fall). A move further than the neighbouring Chunks is a teleport: the spawn hold
 * (below) takes it, never the old border. The Chunk is re-requested `now` and counted as a stall;
 * after 300 ms of holding (gaps of up to {@link HOLD_GAP_TICKS} Ticks included) the Overlay shows
 * the loading hint, and a hold longer than 10 s logs TAE9027 once per Chunk. Owned Entities are
 * clamped into the bounds' soft border (TAE7504 once per Entity).
 *
 * The spawn hold (M13 §8.5 "the M12 spawn hold covers the home Chunk"; the M12 hold itself stands
 * aside while the Open World path runs): an Entity in a Chunk without colliders that never stood
 * in one, or that jumped past the neighbouring Chunks (a server spawn, a respawn, a teleport),
 * stays where it was put with zero velocity until its Chunk has colliders, counted and re-requested
 * like a stall. Without it a character the server spawns 0.05 m above the ground fell below the
 * heightfield before the Chunk was built, and kept falling. On release a character whose feet are
 * below the Chunk's terrain (its Edit Layer applied) is lifted onto it (+ 0.05 m), as the M12 hold
 * lifts: a heightfield has no inside, so a capsule below it falls for good.
 *
 * Internal module.
 *
 * @module
 */

import {
  type Entity,
  type EntityId,
  findOutput,
  type Logger,
  terrainHeightAt,
  type TickTime,
  type Vec3,
  type World,
} from "@toyart/core";
import { teleport } from "@toyart/physics";
import { CHUNK_SIZE_M, worldErrors } from "@toyart/world";
import { engineErrors } from "../engine_errors.ts";
import {
  type ChunkRecord,
  chunkRecordOf,
  findChunkRecord,
  hasColliders,
  type OpenWorldRuntime,
  openWorldRuntimeOf,
} from "./open_world_runtime.ts";
import { openWorldSourcesOf } from "./open_world_sources.ts";
import { updateLoadingHint } from "./loading_hint.ts";

/** Distance a held Entity keeps from the border of the Chunk it may not enter, m. */
export const HOLD_BORDER_INSET_M = 0.05;
/** Holding longer than this shows the loading hint, ms (TUNED). */
export const LOADING_HINT_DELAY_MS = 300;
/** Holding a Chunk longer than this logs TAE9027, ms. */
export const STALL_WARNING_MS = 10_000;
/**
 * Ticks without a hold that still count as one hold for the loading hint (about 166 ms): a Player
 * pressing against the wall now and then, or a slow device that runs several Ticks per Frame while
 * the position is written once per Frame, must not make the hint flicker or never appear.
 */
export const HOLD_GAP_TICKS = 10;
/**
 * A spawn-held Entity found farther than this from its held position (m) was moved by something
 * else between two held Ticks (the server's spawn, a respawn, a teleport): the hold keeps it at
 * the new place instead. One held Tick moves an Entity far less (gravity from rest ≈ 3 mm,
 * walking ≈ 0.1 m), as with the M12 hold's `HOLD_FOLLOW_DISTANCE_M`.
 */
export const SPAWN_HOLD_FOLLOW_DISTANCE_M = 0.5;
/** Feet margin above the terrain of a character the spawn hold lifts on release, m (M12 §13.4). */
export const SPAWN_LIFT_MARGIN_M = 0.05;
/** Ticks between re-requests of a stalled Chunk. */
const REREQUEST_EVERY_TICKS = 60;

const warnedOutside = new WeakMap<World, Set<EntityId>>();

/** One Tick of the hold (the System returns early outside an active Open World). */
export function holdOpenWorld(
  world: World,
  bodies: readonly Entity[],
  characters: readonly Entity[],
  time: TickTime,
  log: Logger,
): void {
  const runtime = openWorldRuntimeOf(world);
  if (!runtime.active) return;
  for (const record of runtime.order) record.stalled = false;
  let held = false;
  for (let i = 0; i < bodies.length; i++) {
    const entity = bodies[i];
    if (entity.rigidBody!.kind !== "dynamic" || entity.characterController !== undefined) continue;
    held = holdEntity(world, runtime, entity, time, log) || held;
  }
  for (let i = 0; i < characters.length; i++) {
    held = holdEntity(world, runtime, characters[i], time, log) || held;
  }
  for (const record of runtime.order) {
    if (record.stalled) continue;
    record.stallSince = -1; // the next hold at this Chunk is a new stall
    record.stallWarned = false;
  }
  if (held) {
    if (runtime.holdSince < 0) runtime.holdSince = time.tick;
    runtime.lastHeldTick = time.tick;
  } else if (runtime.holdSince >= 0 && time.tick - runtime.lastHeldTick > HOLD_GAP_TICKS) {
    runtime.holdSince = -1;
  }
  runtime.holding = held;
  const holdGoesOn = runtime.holdSince >= 0;
  const heldMs = holdGoesOn ? (time.tick - runtime.holdSince) * time.fixedDelta * 1000 : 0;
  updateLoadingHint(world, holdGoesOn && heldMs >= LOADING_HINT_DELAY_MS);
}

/** Holds or clamps one Entity; true when it was held at a Chunk border. */
function holdEntity(
  world: World,
  runtime: OpenWorldRuntime,
  entity: Entity,
  time: TickTime,
  log: Logger,
): boolean {
  if (entity.netRemote !== undefined || entity.streamedChunk !== undefined) return false;
  const position = entity.transform!.position;
  clampToBounds(world, runtime, entity, position, log);
  const x = Math.floor(position.x / CHUNK_SIZE_M);
  const z = Math.floor(position.z / CHUNK_SIZE_M);
  const record = findChunkRecord(runtime, x, z);
  if (record !== undefined && hasColliders(record)) {
    if (runtime.spawnHeld.delete(entity.id)) liftOntoTerrain(world, record, entity, position);
    let good = runtime.lastGood.get(entity.id);
    if (good === undefined) runtime.lastGood.set(entity.id, good = new Float64Array(3));
    good[0] = position.x;
    good[1] = position.y;
    good[2] = position.z;
    return false;
  }
  if (runtime.frozen.has(entity.id)) return false; // frozen with its Chunk (§8.4): it cannot fall
  const good = runtime.lastGood.get(entity.id);
  if (good === undefined) {
    // Never stood in a built Chunk (a spawn): kept in place until this one has colliders.
    holdInPlace(world, runtime, entity, position);
    countStall(world, runtime, x, z, time, log);
    return true;
  }
  const from = { x: Math.floor(good[0] / CHUNK_SIZE_M), z: Math.floor(good[2] / CHUNK_SIZE_M) };
  if (Math.abs(x - from.x) > 1 || Math.abs(z - from.z) > 1) {
    // A jump past the neighbouring Chunks (a respawn or other direct write) is a teleport, as with
    // `game.openWorld.teleport`: holding it at the old border would pull it back for good, so it
    // is held where it landed instead, like a spawn.
    runtime.lastGood.delete(entity.id);
    holdInPlace(world, runtime, entity, position);
    countStall(world, runtime, x, z, time, log);
    return true;
  }
  // Soft wall: stay in the last good Chunk, 0.05 m inside the border it tried to cross.
  const minX = from.x * CHUNK_SIZE_M + HOLD_BORDER_INSET_M;
  const maxX = (from.x + 1) * CHUNK_SIZE_M - HOLD_BORDER_INSET_M;
  const minZ = from.z * CHUNK_SIZE_M + HOLD_BORDER_INSET_M;
  const maxZ = (from.z + 1) * CHUNK_SIZE_M - HOLD_BORDER_INSET_M;
  const towardX = x === from.x ? 0 : Math.sign(x - from.x);
  const towardZ = z === from.z ? 0 : Math.sign(z - from.z);
  position.x = Math.min(Math.max(position.x, minX), maxX);
  position.z = Math.min(Math.max(position.z, minZ), maxZ);
  if (position.y < good[1] - 0.5) position.y = good[1]; // never a fall
  zeroToward(entity.rigidBody?.velocity, towardX, towardZ);
  zeroToward(entity.characterState?.velocity, towardX, towardZ);
  countStall(world, runtime, x, z, time, log);
  return true;
}

/**
 * The spawn hold: keeps the Entity at its held position with zero velocity (the physics teleport,
 * so the body and a character's ground state follow). The held position follows a move of more
 * than {@link SPAWN_HOLD_FOLLOW_DISTANCE_M} between two held Ticks (the server's spawn arriving).
 */
function holdInPlace(
  world: World,
  runtime: OpenWorldRuntime,
  entity: Entity,
  position: Vec3,
): void {
  let held = runtime.spawnHeld.get(entity.id);
  if (held === undefined) {
    runtime.spawnHeld.set(entity.id, held = new Float64Array(3));
    held[0] = position.x;
    held[1] = position.y;
    held[2] = position.z;
  } else {
    const dx = position.x - held[0];
    const dy = position.y - held[1];
    const dz = position.z - held[2];
    const follow = SPAWN_HOLD_FOLLOW_DISTANCE_M;
    if (dx * dx + dy * dy + dz * dz > follow * follow) {
      held[0] = position.x;
      held[1] = position.y;
      held[2] = position.z;
    }
  }
  heldPosition.x = held[0];
  heldPosition.y = held[1];
  heldPosition.z = held[2];
  teleport(world, entity.id, heldPosition);
}

/**
 * A character released from the spawn hold with its feet below the Chunk's terrain (edits applied)
 * goes up onto it, {@link SPAWN_LIFT_MARGIN_M} above. Runs once per release, so the edited terrain
 * it may build is no per-Tick allocation.
 */
function liftOntoTerrain(world: World, record: ChunkRecord, entity: Entity, position: Vec3): void {
  const controller = entity.characterController;
  const data = record.contentData;
  if (controller === undefined || data === null) return;
  const generated = findOutput(data, "terrain")?.data;
  if (generated === undefined) return;
  const layers = openWorldSourcesOf(world).editLayers(world);
  const terrain = layers !== null && layers.get(record.key) !== null
    ? layers.editedTerrain(record.key, generated)
    : generated;
  const localX = position.x - record.key.x * CHUNK_SIZE_M;
  const localZ = position.z - record.key.z * CHUNK_SIZE_M;
  const ground = terrainHeightAt(terrain, localX, localZ);
  const halfHeight = controller.height / 2;
  if (position.y - halfHeight >= ground - SPAWN_LIFT_MARGIN_M) return;
  heldPosition.x = position.x;
  heldPosition.y = ground + SPAWN_LIFT_MARGIN_M + halfHeight;
  heldPosition.z = position.z;
  teleport(world, entity.id, heldPosition);
}

/** Reused argument of the spawn hold's teleport (the hold runs every Tick: no allocation). */
const heldPosition = { x: 0, y: 0, z: 0 };

/** Marks the Chunk (x, z) stalled: counts a new stall, re-requests it, TAE9027 after 10 s. */
function countStall(
  world: World,
  runtime: OpenWorldRuntime,
  x: number,
  z: number,
  time: TickTime,
  log: Logger,
): void {
  const missing = chunkRecordOf(runtime, { x, z });
  if (missing.stallSince < 0) {
    runtime.stalls++;
    missing.stallSince = time.tick;
  }
  missing.stalled = true;
  const heldTicks = time.tick - missing.stallSince;
  if (heldTicks % REREQUEST_EVERY_TICKS === 0) {
    // retry, not request: a refused Chunk is asked for again too (an unavailable one may be back).
    openWorldSourcesOf(world).link(world)?.retry([
      { key: missing.key, detail: "full", priority: "now" },
    ]);
  }
  if (!missing.stallWarned && heldTicks * time.fixedDelta * 1000 > STALL_WARNING_MS) {
    missing.stallWarned = true;
    log.warn(engineErrors.chunkStalled({ chunk: missing.id, seconds: STALL_WARNING_MS / 1000 }));
  }
}

/** Zeroes the x/z velocity components that point toward the missing Chunk. */
function zeroToward(velocity: Vec3 | undefined, towardX: number, towardZ: number): void {
  if (velocity === undefined) return;
  if (towardX !== 0 && Math.sign(velocity.x) === towardX) velocity.x = 0;
  if (towardZ !== 0 && Math.sign(velocity.z) === towardZ) velocity.z = 0;
}

/** WLD-18: clamps an owned Entity into the bounds' soft border (TAE7504 once per Entity). */
function clampToBounds(
  world: World,
  runtime: OpenWorldRuntime,
  entity: Entity,
  position: Vec3,
  log: Logger,
): void {
  const streamer = runtime.streamer;
  if (streamer === null || streamer.bounds === null) return;
  const x = position.x, z = position.z;
  if (!streamer.clampToBounds(position)) return;
  let warned = warnedOutside.get(world);
  if (warned === undefined) warnedOutside.set(world, warned = new Set());
  if (warned.has(entity.id)) return;
  warned.add(entity.id);
  log.warn(worldErrors.positionOutsideBounds({ entity: String(entity.id), x, z }));
}
