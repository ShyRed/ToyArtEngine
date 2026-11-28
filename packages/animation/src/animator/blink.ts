/**
 * Procedural blink (ANI-13, M04 §13.3 step 7): a pure, allocation-free schedule on Tick numbers.
 *
 * Each blink starts `interval` after the previous one ended (interval uniform in `intervalS`,
 * drawn from the Entity's blink seed and the Tick the previous blink ended), stays closed for
 * `closedS`, and eases over 2 Ticks at each edge: the weight is 0.5 on the first and the last
 * closed Tick, 1 in between, 0 outside.
 *
 * @module
 */

import { deriveSeed, type Seed } from "@toyart/core";
import type { CompiledBlink } from "./compiled_graph.ts";

/** easeInOutSine(1/2): the weight on an edge Tick (the middle of the 2-Tick ease). */
const EDGE_WEIGHT = 0.5;
const TWO_POW_32 = 4294967296;

/** The blink seed of an Entity: `deriveSeed(world.seed, "blink", uid ?? EntityId)`. Setup-time. */
export function blinkSeed(worldSeed: Seed, uid: string | null, entityId: number): Seed {
  return deriveSeed(worldSeed, "blink", uid ?? entityId);
}

/**
 * A uniform number in [0, 1) from `seed` and `tick` (MurmurHash3's 32-bit finalizer over the seed
 * mixed with the Tick). Allocation-free integer math; the result is written to `out[0]`.
 */
export function blinkUniform(seed: Seed, tick: number, out: Float64Array): void {
  let h = (seed ^ Math.imul(tick | 0, 0x9e3779b1)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  out[0] = (h >>> 0) / TWO_POW_32;
}

/** Inputs and outputs of {@link stepBlink}, reused across Entities. */
export class BlinkState {
  /** The Entity's blink seed (set by the caller before {@link stepBlink}). */
  seed = 0;
  /** Ticks per second (set by the caller). */
  tickRate = 60;
  /** First and last closed Tick of the current or next blink (-1 = none scheduled yet). */
  startTick = -1;
  endTick = -1;
  /** The morph weight at the Tick. */
  weight = 0;
  /** Scratch for the uniform draw. */
  readonly draw = new Float64Array(1);
}

/**
 * Advance the schedule to `tick` and compute the weight. A blink is scheduled when none is
 * (from `tick`) or when the current one has ended (from its end Tick). Numbers travel in `state`
 * and `blink`, never as arguments (V8 boxes a double passed to a call it does not inline).
 */
export function stepBlink(state: BlinkState, blink: CompiledBlink, tick: number): void {
  if (state.endTick < 0 || tick > state.endTick) {
    const from = state.endTick < 0 ? tick : state.endTick;
    blinkUniform(state.seed, from, state.draw);
    const min = blink.intervalMinS;
    const intervalS = min + state.draw[0] * (blink.intervalMaxS - min);
    const interval = Math.max(1, Math.round(intervalS * state.tickRate));
    const closed = Math.max(1, Math.round(blink.closedS * state.tickRate));
    state.startTick = from + interval;
    state.endTick = state.startTick + closed - 1;
  }
  const start = state.startTick;
  const end = state.endTick;
  if (tick < start || tick > end) state.weight = 0;
  else if (tick === start || tick === end) state.weight = EDGE_WEIGHT;
  else state.weight = 1;
}
