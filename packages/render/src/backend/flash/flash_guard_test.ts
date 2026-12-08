/**
 * The Luminance Guard's onset logic (A11Y-09; M18 contract §13.7), pure: an onset is the mean
 * OKLab L rising by at least 0.15 within 0.25 s; after three output onsets in a second the guard
 * engages (weight ramps up, ceiling = the level before the last onset + margin), a strobing input
 * then shows at most three output onsets per second, and the weight ramps down when the window
 * clears. Driven with a CPU model of the graph's guard formula.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  GUARD_MARGIN_L,
  type GuardInput,
  LuminanceGuard,
  type MutableFlashStats,
  OnsetDetector,
} from "./flash_guard.ts";

function freshStats(): MutableFlashStats {
  return {
    requested: 0,
    suppressed: 0,
    guardOnsets: 0,
    guardDamped: 0,
    outputOnsetsMaxPerSecond: 0,
  };
}

/** The graph's per-pixel guard on a uniform-lightness frame: mix(L, min(L, ceiling), weight). */
function guarded(guard: LuminanceGuard, inputL: number): number {
  return inputL + (Math.min(inputL, guard.ceiling) - inputL) * guard.weight;
}

/** Runs `seconds` of 60 fps Frames with input lightness `lightAt(ms)`; returns the output onsets. */
function run(
  guard: LuminanceGuard,
  lightAt: (ms: number) => number,
  fromMs: number,
  seconds: number,
): number[] {
  const output = new OnsetDetector();
  const onsets: number[] = [];
  const input: GuardInput = { nowMs: 0, inputL: 0, outputL: 0 };
  for (let frame = 0; frame < seconds * 60; frame++) {
    input.nowMs = fromMs + frame * (1000 / 60);
    guard.frame(input);
    input.inputL = lightAt(input.nowMs);
    input.outputL = guarded(guard, input.inputL);
    guard.measure(input);
    if (output.push(input, true)) onsets.push(input.nowMs);
  }
  return onsets;
}

/** The most onsets within any 1 s window. */
function maxPerSecond(onsets: readonly number[]): number {
  let best = 0;
  for (const start of onsets) {
    best = Math.max(best, onsets.filter((t) => t >= start && t < start + 1000).length);
  }
  return best;
}

Deno.test("onset detector: a rise of 0.15 within 0.25 s counts once until the level falls back", () => {
  const detector = new OnsetDetector();
  const at = (nowMs: number, inputL: number): GuardInput => ({ nowMs, inputL, outputL: 0 });
  assertEquals(detector.push(at(0, 0.4), false), false);
  assertEquals(detector.push(at(100, 0.5), false), false); // +0.1
  assertEquals(detector.push(at(200, 0.56), false), true); // +0.16 within 0.25 s
  assertEquals(detector.push(at(250, 0.8), false), false); // still high: no second onset
  assertEquals(detector.push(at(300, 0.7), false), false); // fell 0.1 below the peak: re-armed
  assertEquals(detector.push(at(350, 0.9), false), true);
  assertEquals(detector.onsetsWithin(at(350, 0)), 2);
  // A slow ramp (0.15 over 1 s) is no onset.
  const slow = new OnsetDetector();
  let onsets = 0;
  for (let t = 0; t <= 1000; t += 16) {
    onsets += slow.push(at(t, 0.3 + 0.15 * t / 1000), false) ? 1 : 0;
  }
  assertEquals(onsets, 0);
});

Deno.test("guard: a 10 Hz strobe shows at most 3 output onsets per second; stats count it", () => {
  const stats = freshStats();
  const guard = new LuminanceGuard(stats);
  // Dark 0.3, every 100 ms a 40 ms full-white burst (L 1).
  const strobe = (ms: number) => (ms % 100) < 40 ? 1 : 0.3;
  const onsets = run(guard, strobe, 0, 4);
  assert(maxPerSecond(onsets) <= 3, `output onsets per second: ${maxPerSecond(onsets)}`);
  assert(stats.guardOnsets >= 30, `input onsets counted: ${stats.guardOnsets}`);
  assert(stats.guardDamped >= stats.guardOnsets - 12, `damped: ${stats.guardDamped}`);
  assertEquals(stats.outputOnsetsMaxPerSecond, 3);
  assert(guard.engaged);
  assertAlmostEquals(guard.ceiling, 0.3 + GUARD_MARGIN_L, 1e-9);
});

Deno.test("guard: three onsets pass untouched; the weight ramps down after the window clears", () => {
  const stats = freshStats();
  const guard = new LuminanceGuard(stats);
  // Three bursts in the first second, then dark.
  const three = (ms: number) => ms < 1000 && (ms % 300) < 50 ? 1 : 0.3;
  const onsets = run(guard, three, 0, 1);
  assertEquals(onsets.length, 3); // 300, 600 and 900 ms (the burst at 0 ms is the first sample)
  assertEquals(stats.guardDamped, 0);
  assert(guard.weight > 0, "engaged after the third onset");
  run(guard, () => 0.3, 1000, 2);
  assertEquals(guard.weight, 0);
  assertEquals(guard.ceiling, 1);
  assertEquals(guard.engaged, false);
});

Deno.test("guard: steady scenes never engage it", () => {
  const stats = freshStats();
  const guard = new LuminanceGuard(stats);
  run(guard, (ms) => 0.5 + 0.05 * Math.sin(ms / 100), 0, 3);
  assertEquals([guard.weight, stats.guardOnsets, stats.outputOnsetsMaxPerSecond], [0, 0, 0]);
});
