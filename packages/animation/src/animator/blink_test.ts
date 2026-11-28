/**
 * Procedural blink (ANI-13, M04 §13.3 step 7): deterministic from the blink seed and the Tick,
 * intervals uniform in intervalS, closedS long, eased over 2 Ticks at each edge.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { deriveSeed } from "@toyart/core";
import { blinkSeed, BlinkState, blinkUniform, stepBlink } from "./blink.ts";
import type { CompiledBlink } from "./compiled_graph.ts";

const BLINK: CompiledBlink = {
  morph: "eyes-closed",
  morphSlot: 0,
  intervalMinS: 2,
  intervalMaxS: 6,
  closedS: 0.12,
};

/** The morph weight per Tick for `ticks` Ticks. */
function weights(seed: number, ticks: number): { weights: number[]; starts: number[] } {
  const state = new BlinkState();
  state.seed = seed;
  const out: number[] = [];
  const starts = new Set<number>();
  for (let tick = 0; tick < ticks; tick++) {
    stepBlink(state, BLINK, tick);
    out.push(state.weight);
    starts.add(state.startTick);
  }
  return { weights: out, starts: [...starts] };
}

Deno.test("the seed is deriveSeed(world seed, 'blink', uid ?? EntityId)", () => {
  assertEquals(blinkSeed(7, "toy-1", 3), deriveSeed(7, "blink", "toy-1"));
  assertEquals(blinkSeed(7, null, 3), deriveSeed(7, "blink", 3));
});

Deno.test("blinks: 0.5 on edge Ticks, 1 in between, closed 0.12 s, intervals in [2, 6] s", () => {
  const { weights: w, starts } = weights(blinkSeed(1, "toy", 1), 60 * 60);
  const closed = [];
  for (let tick = 0; tick < w.length; tick++) {
    if (w[tick] > 0 && (tick === 0 || w[tick - 1] === 0)) closed.push(tick);
  }
  assert(closed.length >= 10 && closed.length <= 30, `${closed.length} blinks in 60 s`);
  for (let i = 0; i < closed.length; i++) {
    const start = closed[i];
    assertEquals(w.slice(start, start + 8), [0.5, 1, 1, 1, 1, 1, 0.5, 0], "7 closed Ticks");
    if (i > 0) {
      const gap = start - (closed[i - 1] + 6);
      assert(gap >= 120 && gap <= 360, `interval ${gap} Ticks`);
    }
  }
  assert(starts.length > 1);
});

Deno.test("deterministic per seed; different seeds blink at different Ticks", () => {
  const a = weights(blinkSeed(1, "toy-a", 1), 1200).weights;
  assertEquals(weights(blinkSeed(1, "toy-a", 1), 1200).weights, a);
  assertNotEquals(weights(blinkSeed(1, "toy-b", 1), 1200).weights, a);
  const draw = new Float64Array(1);
  for (let tick = 0; tick < 1000; tick++) {
    blinkUniform(12345, tick, draw);
    assert(draw[0] >= 0 && draw[0] < 1);
  }
});
