/**
 * Adaptive Quality (PERF-08; M18 contract §8.3): a step down only with dynamic resolution at its
 * floor, once per level per Game; a single step up per Game with GPU headroom held for 10 s, never
 * without GPU timing; the memory survives a new controller (device loss recovery).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  ADAPTIVE_QUALITY_WARMUP_FRAMES,
  type AdaptiveFrameSample,
  AdaptiveQuality,
  createAdaptiveQualityMemory,
} from "./adaptive_quality.ts";

const TARGET_MS = 1000 / 60;

function sample(): AdaptiveFrameSample {
  return {
    intervalMs: TARGET_MS,
    targetMs: TARGET_MS,
    gpuMs: NaN,
    frameWorkMs: NaN,
    dynamicAtFloor: false,
    dynamicAtCeiling: true,
    targetRelaxed: false,
  };
}

/** Runs `ms` of Frames (after the warm-up); returns the first switch, or null. */
function run(quality: AdaptiveQuality, input: AdaptiveFrameSample, ms: number): string | null {
  for (let frame = 0; frame < ADAPTIVE_QUALITY_WARMUP_FRAMES; frame++) quality.frame(input, true);
  for (let spent = 0; spent < ms; spent += input.intervalMs) {
    const next = quality.frame(input, true);
    if (next !== null) return next;
  }
  return null;
}

Deno.test("adaptive quality: slow Frames step down only when dynamic resolution is at its floor", () => {
  const input = sample();
  input.intervalMs = 30; // 1.8 T
  input.dynamicAtCeiling = false;
  assertEquals(run(new AdaptiveQuality("high"), input, 10_000), null);
  input.dynamicAtFloor = true;
  const quality = new AdaptiveQuality("high");
  assertEquals(run(quality, input, 10_000), "medium");
  assert(quality.lastMeanMs > 1.25 * TARGET_MS);
});

Deno.test("adaptive quality: once per level per Game, also across controllers", () => {
  const memory = createAdaptiveQualityMemory();
  const input = sample();
  input.intervalMs = 30;
  input.dynamicAtFloor = true;
  input.dynamicAtCeiling = false;
  assertEquals(run(new AdaptiveQuality("high", memory), input, 10_000), "medium");
  // A recovered backend starting at high again does not step down from high a second time.
  assertEquals(run(new AdaptiveQuality("high", memory), input, 10_000), null);
  assertEquals(run(new AdaptiveQuality("medium", memory), input, 10_000), "low");
  assertEquals(run(new AdaptiveQuality("low", memory), input, 10_000), null);
});

Deno.test("adaptive quality: steps up once with GPU and Frame work at most 0.4 T for 10 s", () => {
  const memory = createAdaptiveQualityMemory();
  const input = sample();
  input.gpuMs = 0.3 * TARGET_MS;
  input.frameWorkMs = 0.3 * TARGET_MS;
  const quality = new AdaptiveQuality("low", memory);
  assert(quality.probing);
  assertEquals(run(quality, input, 9_000), null);
  assertEquals(run(new AdaptiveQuality("low", memory), input, 10_500), "medium");
  assert(memory.steppedUp);
  const after = new AdaptiveQuality("medium", memory);
  assertEquals(after.probing, false);
  assertEquals(run(after, input, 30_000), null, "only once per Game");
});

Deno.test("adaptive quality: never steps up without GPU timing, busy GPU or below the ceiling", () => {
  const input = sample();
  input.frameWorkMs = 0.1 * TARGET_MS;
  assertEquals(run(new AdaptiveQuality("low"), input, 30_000), null); // gpuMs NaN
  input.gpuMs = 0.5 * TARGET_MS;
  assertEquals(run(new AdaptiveQuality("low"), input, 30_000), null);
  input.gpuMs = 0.1 * TARGET_MS;
  input.dynamicAtCeiling = false;
  assertEquals(run(new AdaptiveQuality("low"), input, 30_000), null);
  assertEquals(new AdaptiveQuality("high").probing, false);
});

Deno.test("adaptive quality: inactive (autoQuality off, page hidden) ignores Frames", () => {
  const input = sample();
  input.intervalMs = 50;
  input.dynamicAtFloor = true;
  const quality = new AdaptiveQuality("high");
  for (let frame = 0; frame < 2000; frame++) assertEquals(quality.frame(input, false), null);
});

Deno.test("adaptive quality: no step up against a relaxed (paused, unfocused, idle) target", () => {
  const memory = createAdaptiveQualityMemory();
  const input = sample();
  // A 30 fps pause target: 10 ms of GPU time fits 0.4 T there, but not the 60 fps gameplay budget.
  input.targetMs = 1000 / 30;
  input.intervalMs = 1000 / 30;
  input.gpuMs = 10;
  input.frameWorkMs = 2;
  input.targetRelaxed = true;
  const quality = new AdaptiveQuality("medium", memory);
  assertEquals(run(quality, input, 30_000), null);
  assertEquals(memory.steppedUp, false, "the once-per-Game step up is not spent on a pause");
  // Headroom seen while relaxed does not count towards the 10 s once play resumes.
  input.targetRelaxed = false;
  input.targetMs = TARGET_MS;
  input.intervalMs = TARGET_MS;
  input.gpuMs = 0.3 * TARGET_MS;
  for (let spent = 0; spent < 9_000; spent += input.intervalMs) {
    assertEquals(quality.frame(input, true), null);
  }
});

Deno.test("adaptive quality: never steps up into a level it stepped down from", () => {
  const memory = createAdaptiveQualityMemory();
  const slow = sample();
  slow.intervalMs = 30;
  slow.dynamicAtFloor = true;
  slow.dynamicAtCeiling = false;
  assertEquals(run(new AdaptiveQuality("high", memory), slow, 10_000), "medium");
  // A light stretch on medium: plenty of headroom, but high already measured too slow.
  const light = sample();
  light.gpuMs = 0.1 * TARGET_MS;
  light.frameWorkMs = 0.1 * TARGET_MS;
  const medium = new AdaptiveQuality("medium", memory);
  assertEquals(medium.probing, false, "no GPU timestamps for a step that cannot happen");
  assertEquals(run(medium, light, 30_000), null);
  assertEquals(memory.steppedUp, false);
  // The heavy scene returns: medium can still step down to low.
  medium.restart("medium");
  assertEquals(run(medium, slow, 10_000), "low");
  // On low, medium was stepped down from too: no step up remains.
  assertEquals(new AdaptiveQuality("low", memory).probing, false);
});

Deno.test("adaptive quality: a step down from one level leaves the step up into another", () => {
  const memory = createAdaptiveQualityMemory();
  memory.steppedFrom.add("high");
  assertEquals(new AdaptiveQuality("low", memory).probing, true, "low to medium is still open");
});

Deno.test("adaptive quality: steps down ultra → high (M21 §3.3)", () => {
  const input = sample();
  input.intervalMs = 30;
  input.dynamicAtFloor = true;
  input.dynamicAtCeiling = false;
  assertEquals(run(new AdaptiveQuality("ultra"), input, 10_000), "high");
});

Deno.test("adaptive quality: never steps up into ultra, and does not probe from high or ultra", () => {
  const input = sample();
  input.gpuMs = 0.1 * TARGET_MS;
  input.frameWorkMs = 0.1 * TARGET_MS;
  for (const level of ["high", "ultra"] as const) {
    const quality = new AdaptiveQuality(level);
    assertEquals(quality.probing, false, level);
    assertEquals(run(quality, input, 30_000), null, level);
  }
});
