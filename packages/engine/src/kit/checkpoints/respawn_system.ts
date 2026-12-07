/**
 * The respawn Systems (M16 contract §6):
 *
 * - `kitCheckpoints.respawn` (tick, after `engine.playerIntent`): starts a respawn on `died` (with
 *   `respawner.onDeath`) for Entities the kit simulates here, and advances every running sequence
 *   `fadeOut → hold → teleport → fadeIn` by Ticks: the Character's `characterIntent` stays
 *   neutral, slot 0's sequence writes `screenFade`.
 * - `kitCheckpoints.fallOut` (postTick, after `physicsWriteback`, before `world.levelSettings`):
 *   a respawner with `onFallOut` below the Level's `killPlaneY` starts its respawn and is held
 *   just above the plane until the teleport, so the M04 kill plane (`levelFellOut`, which would
 *   move it to the spawn point at once) never sees it: the kit owns its respawn.
 *
 * @module
 */

import { defineSystem, type Entity, type Vec3, type World } from "@toyart/core";
import { teleport } from "@toyart/physics";
import { kitSimulatesHere } from "../kit_simulates_here.ts";
import { liveEntity } from "../combat/optional_events.ts";
import { setScreenFade } from "./screen_fade.ts";
import { type RespawnSequence, type RespawnState, respawnStateOf } from "./respawn_state.ts";
import { startRespawn, teleportToRespawn } from "./respawn_sequence.ts";
import { scratchVec3 } from "../combat/scratch_vec3.ts";

/** Height above the kill plane a fallen respawner is held at during its fade (m). */
export const FALL_OUT_HOLD_ABOVE_M = 0.05;

/** System `kitCheckpoints.respawn`. */
export const respawnSystem = defineSystem({
  phase: "tick",
  after: ["engine.playerIntent"],
  doc:
    "Starts respawns on died and advances each respawn sequence (fade out, hold, teleport, fade in) by Ticks, with neutral intent and the screen fade.",
  run(world, ctx) {
    const state = respawnStateOf(world);
    const tick = ctx.time.tick;
    const died = state.died.read(world);
    for (let i = 0; i < died.length; i++) {
      const entity = liveEntity(world, died[i].entity);
      if (entity?.respawner === undefined || !entity.respawner.onDeath) continue;
      if (!kitSimulatesHere(world, entity.id)) continue;
      startRespawn(world, state, entity, tick, null);
    }
    if (state.sequences.size === 0) {
      setScreenFade(world, 0);
      return;
    }
    let fade = 0;
    for (const [id, sequence] of state.sequences) {
      const entity = world.get(id);
      if (entity === undefined) {
        state.sequences.delete(id);
        continue;
      }
      writeNeutralIntent(entity);
      advance(world, state, entity, sequence, tick);
      if (!state.sequences.has(id)) continue;
      if (sequence.fade) fade = Math.max(fade, fadeOf(state, sequence, tick));
    }
    setScreenFade(world, fade);
  },
});

/** Moves the sequence through every stage that ended by `tick` (zero-length stages included). */
function advance(
  world: World,
  state: RespawnState,
  entity: Entity,
  sequence: RespawnSequence,
  tick: number,
): void {
  while (tick >= sequence.stageEnd) {
    const end = sequence.stageEnd;
    if (sequence.stage === "fadeOut") {
      enter(sequence, "hold", end, state.holdTicks);
    } else if (sequence.stage === "hold") {
      sequence.held = null;
      teleportToRespawn(world, entity);
      enter(sequence, "fadeIn", end, state.fadeInTicks);
    } else {
      state.sequences.delete(entity.id);
      return;
    }
  }
}

function enter(
  sequence: RespawnSequence,
  stage: RespawnSequence["stage"],
  start: number,
  ticks: number,
) {
  sequence.stage = stage;
  sequence.stageStart = start;
  sequence.stageEnd = start + ticks;
}

/** The screen fade of a sequence at `tick` (0..1). */
function fadeOf(state: RespawnState, sequence: RespawnSequence, tick: number): number {
  const elapsed = tick - sequence.stageStart;
  switch (sequence.stage) {
    case "fadeOut":
      return state.fadeOutTicks === 0 ? 1 : elapsed / state.fadeOutTicks;
    case "hold":
      return 1;
    case "fadeIn":
      return state.fadeInTicks === 0 ? 0 : 1 - elapsed / state.fadeInTicks;
  }
}

/** No movement and no jump while respawning. */
function writeNeutralIntent(entity: Entity): void {
  const intent = entity.characterIntent;
  if (intent === undefined) return;
  if (intent.move.x !== 0) intent.move.x = 0;
  if (intent.move.y !== 0) intent.move.y = 0;
  if (intent.jump) intent.jump = false;
}

/** Reused hold position. */
const scratch: Vec3 = scratchVec3();

/** System `kitCheckpoints.fallOut`. */
export const fallOutSystem = defineSystem({
  phase: "postTick",
  after: ["physicsWriteback"],
  before: ["world.levelSettings"],
  queries: { respawners: { with: ["respawner", "transform"] } },
  doc:
    "Starts the respawn of a respawner (onFallOut) below the kill plane and holds it just above the plane until its teleport, instead of the Level spawn point teleport.",
  run(world, ctx) {
    const killPlaneY = world.resource("level").document?.settings?.killPlaneY;
    const state = respawnStateOf(world);
    if (killPlaneY === undefined && state.sequences.size === 0) return;
    const list = ctx.queries.respawners.entities;
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      const sequence = state.sequences.get(entity.id);
      if (sequence !== undefined) {
        if (sequence.held !== null) teleport(world, entity.id, sequence.held);
        continue;
      }
      const position = entity.transform.position;
      if (killPlaneY === undefined || !(position.y < killPlaneY)) continue;
      if (!entity.respawner.onFallOut || !kitSimulatesHere(world, entity.id)) continue;
      scratch.x = position.x;
      scratch.y = killPlaneY + FALL_OUT_HOLD_ABOVE_M;
      scratch.z = position.z;
      teleport(world, entity.id, scratch);
      startRespawn(world, state, entity, ctx.time.tick, {
        x: scratch.x,
        y: scratch.y,
        z: scratch.z,
      });
    }
  },
});
