/**
 * The body of `engine.criticalHold` (M12 contract §13.4): holds the characters this client
 * simulates in place until the Critical Data's colliders have bodies, releases them on
 * unavailability or after {@link CRITICAL_HOLD_TIMEOUT_MS} (TAE9022), and lifts characters out of
 * the ground after a regeneration.
 *
 * Loads with the generation code (`generation_glue.ts`); the eager System only checks whether
 * anything is held or a lift is pending. Internal module.
 *
 * @module
 */

import {
  type Entity,
  findOutput,
  type Logger,
  terrainHeightAt,
  type TickTime,
  type World,
} from "@toyart/core";
import { teleport } from "@toyart/physics";
import { engineErrors } from "../engine_errors.ts";
import {
  CRITICAL_HOLD_TIMEOUT_MS,
  type CriticalRuntime,
  criticalStoreOf,
  markCriticalReady,
} from "./critical_runtime.ts";

/** Lift margin above the terrain after a regeneration (§13.4). */
const LIFT_MARGIN_M = 0.05;

/**
 * A held character found farther than this from its held position (m) was moved by something
 * else between two held Ticks: the server's spawn (`RoomJoined.spawn`, M12 §10.3) or another
 * teleport. The hold then keeps it there instead (§13.4 "its spawn (or current) position"). One
 * Tick from zero velocity moves a character far less (gravity ≈ 3 mm, walking ≈ 0.1 m).
 */
export const HOLD_FOLLOW_DISTANCE_M = 0.5;

/** One Tick of the hold and lift (the System returned early when neither is due). */
export function holdCriticalCharacters(
  world: World,
  runtime: CriticalRuntime,
  characters: readonly Entity[],
  time: TickTime,
  log: Logger,
): void {
  if (runtime.liftPending && runtime.revision > 0 && time.tick >= runtime.builtAtTick) {
    runtime.liftPending = false;
    liftCharacters(world, runtime, characters);
  }
  if (!runtime.holding) return;
  if (runtime.revision > 0 && time.tick >= runtime.builtAtTick) {
    // The colliders got their bodies in this Tick's physics.sync. A character held below the
    // terrain (the server's spawn is its feet + 0.05 m, §10.3) is lifted onto it first.
    liftCharacters(world, runtime, characters);
    markCriticalReady(runtime);
    return;
  }
  if (runtime.holdStart < 0) runtime.holdStart = time.tick;
  if ((time.tick - runtime.holdStart) * time.fixedDelta * 1000 >= CRITICAL_HOLD_TIMEOUT_MS) {
    const level = world.resource("level").currentId ?? world.resource("level").current ?? "";
    log.warn(engineErrors.groundHoldTimedOut({ level, timeoutMs: CRITICAL_HOLD_TIMEOUT_MS }));
    if (!runtime.warnedUnavailable) {
      runtime.warnedUnavailable = true;
      log.warn(
        engineErrors.criticalDataUnavailable({ level, reason: "no Critical Data in time" }),
      );
    }
    markCriticalReady(runtime);
    return;
  }
  holdCharacters(world, runtime, characters);
}

/** Keeps every simulated character at its held position with zero velocity. */
function holdCharacters(
  world: World,
  runtime: CriticalRuntime,
  characters: readonly Entity[],
): void {
  for (let i = 0; i < characters.length; i++) {
    const character = characters[i];
    if (character.netRemote !== undefined) continue; // Remote Copies follow their Owner
    const position = character.transform!.position;
    let held = runtime.held.get(character.id);
    if (held === undefined) {
      held = { x: position.x, y: position.y, z: position.z };
      runtime.held.set(character.id, held);
    } else {
      const dx = position.x - held.x;
      const dy = position.y - held.y;
      const dz = position.z - held.z;
      if (dx * dx + dy * dy + dz * dz > HOLD_FOLLOW_DISTANCE_M * HOLD_FOLLOW_DISTANCE_M) {
        held.x = position.x;
        held.y = position.y;
        held.z = position.z;
      }
    }
    teleport(world, character.id, held);
  }
}

/** Moves characters whose feet are below the new terrain up onto it (+ 0.05 m). */
function liftCharacters(
  world: World,
  runtime: CriticalRuntime,
  characters: readonly Entity[],
): void {
  const data = criticalStoreOf(world)?.get(runtime.chunk);
  const terrain = data === undefined ? undefined : findOutput(data, "terrain");
  if (terrain === undefined) return;
  for (const character of characters) {
    if (character.netRemote !== undefined) continue;
    const position = character.transform!.position;
    const localX = position.x - runtime.chunk.x * 64;
    const localZ = position.z - runtime.chunk.z * 64;
    if (localX < 0 || localX > 64 || localZ < 0 || localZ > 64) continue;
    const ground = terrainHeightAt(terrain.data, localX, localZ);
    const halfHeight = (character.characterController?.height ?? 0) / 2;
    const feet = position.y - halfHeight;
    if (feet >= ground - LIFT_MARGIN_M) continue;
    const target = { x: position.x, y: ground + LIFT_MARGIN_M + halfHeight, z: position.z };
    teleport(world, character.id, target);
    const held = runtime.held.get(character.id);
    if (held !== undefined) held.y = target.y;
  }
}
