/**
 * Per-World state of the kit's respawns (M16 contract §6): the respawn sequences running now
 * (`fadeOut → hold → teleport → fadeIn`, timed in Ticks), the stage lengths in Ticks from the
 * resolved kit options, and the lazy `died` reader. Kept outside the World in a WeakMap, so one
 * Plugin object can serve several Games.
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import { OptionalEventReader } from "../combat/optional_events.ts";

/** The stages of a respawn sequence. */
export type RespawnStage = "fadeOut" | "hold" | "fadeIn";

/** One running respawn. */
export interface RespawnSequence {
  stage: RespawnStage;
  /** The Tick the current stage started. */
  stageStart: number;
  /** The Tick the current stage ends (the next stage starts). */
  stageEnd: number;
  /** True for slot 0's Character: the sequence drives `screenFade`. */
  readonly fade: boolean;
  /** After a fall-out: where the Entity is held (just above the kill plane) until the teleport. */
  held: Vec3 | null;
}

/** The respawn state of one World. */
export interface RespawnState {
  /** Stage lengths in Ticks (from `KitOptions.respawn`). */
  fadeOutTicks: number;
  holdTicks: number;
  fadeInTicks: number;
  /** Running respawns by Entity. */
  readonly sequences: Map<EntityId, RespawnSequence>;
  /** `died` (registered by the combat feature, when installed). */
  readonly died: OptionalEventReader<"died">;
}

const states = new WeakMap<World, RespawnState>();

/** The respawn state of `world`, created on first use. */
export function respawnStateOf(world: World): RespawnState {
  let state = states.get(world);
  if (state === undefined) {
    state = {
      fadeOutTicks: 0,
      holdTicks: 0,
      fadeInTicks: 0,
      sequences: new Map(),
      died: new OptionalEventReader("died"),
    };
    states.set(world, state);
  }
  return state;
}

/** Forgets the state (Plugin teardown). */
export function disposeRespawnState(world: World): void {
  states.get(world)?.died.dispose();
  states.delete(world);
}

/** Ticks a stage of `seconds` lasts at `fixedDelta` (like `timer.start`: ceil, 0 for 0). */
export function stageTicks(seconds: number, fixedDelta: number): number {
  return seconds > 0 ? Math.ceil(seconds / fixedDelta - 1e-9) : 0;
}
