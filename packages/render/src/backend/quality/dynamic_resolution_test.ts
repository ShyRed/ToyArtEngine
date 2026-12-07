/**
 * The Dynamic Resolution controller (REN-24; M18 contract §8.2): steps of 0.1 between 0.5 and the
 * ceiling, two slow windows down, eight fast windows up (GPU headroom when known), a cooldown, a
 * warm-up after reset, the ceiling when disabled.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  DYNAMIC_RESOLUTION_WARMUP_FRAMES,
  DynamicResolutionController,
  type DynamicResolutionState,
  type ResolutionFrameSample,
} from "./dynamic_resolution.ts";

const TARGET_MS = 1000 / 60;

function setup(ceiling = 1): {
  state: DynamicResolutionState;
  controller: DynamicResolutionController;
  sample: ResolutionFrameSample;
} {
  const state: DynamicResolutionState = { enabled: true, scale: 0, ceiling };
  const controller = new DynamicResolutionController(state);
  return { state, controller, sample: { intervalMs: TARGET_MS, targetMs: TARGET_MS, gpuMs: NaN } };
}

/** Feeds `ms` of Frames at `intervalMs`; returns the scales after each change. */
function feed(
  controller: DynamicResolutionController,
  state: DynamicResolutionState,
  sample: ResolutionFrameSample,
  intervalMs: number,
  ms: number,
  gpuMs = NaN,
): number[] {
  const changes: number[] = [];
  sample.intervalMs = intervalMs;
  sample.gpuMs = gpuMs;
  for (let spent = 0; spent < ms; spent += intervalMs) {
    if (controller.frame(sample)) changes.push(state.scale);
  }
  return changes;
}

function warmUp(controller: DynamicResolutionController, sample: ResolutionFrameSample): void {
  for (let frame = 0; frame < DYNAMIC_RESOLUTION_WARMUP_FRAMES; frame++) controller.frame(sample);
}

Deno.test("dynamic resolution: slow Frames step down by 0.1 every cooldown to the 0.5 floor", () => {
  const { state, controller, sample } = setup();
  assertEquals(state.scale, 1);
  warmUp(controller, sample);
  const changes = feed(controller, state, sample, 30, 20_000); // 33 fps against 60
  assertEquals(changes, [0.9, 0.8, 0.7, 0.6, 0.5]);
  assert(controller.atFloor);
});

Deno.test("dynamic resolution: the cooldown spaces changes 2 s apart", () => {
  const { controller, sample } = setup();
  warmUp(controller, sample);
  let spent = 0;
  const at: number[] = [];
  sample.intervalMs = 30;
  for (; spent < 7000; spent += 30) if (controller.frame(sample)) at.push(spent);
  for (let i = 1; i < at.length; i++) assert(at[i] - at[i - 1] >= 2000 - 30, `${at}`);
  assert(at.length >= 2);
});

Deno.test("dynamic resolution: fast windows step up only with GPU headroom when GPU time is known", () => {
  const { state, controller, sample } = setup();
  warmUp(controller, sample);
  feed(controller, state, sample, 30, 5000);
  const low = state.scale;
  assert(low < 1);
  // On budget but the GPU is busy (0.9 T): no step up.
  assertEquals(feed(controller, state, sample, TARGET_MS, 10_000, 0.9 * TARGET_MS), []);
  // GPU headroom: up once per cooldown after 8 fast windows (4 s).
  const changes = feed(controller, state, sample, TARGET_MS, 6000, 0.5 * TARGET_MS);
  assertEquals(changes.length, 1);
  assertEquals(changes[0], Math.round((low + 0.1) * 100) / 100);
  // Without GPU timing the interval alone decides.
  const more = feed(controller, state, sample, TARGET_MS, 20_000);
  assertEquals(more.at(-1), 1);
  assert(controller.atCeiling);
});

Deno.test("dynamic resolution: the ceiling is resolutionScale; disabled holds the ceiling", () => {
  const { state, controller, sample } = setup(0.75);
  assertEquals(state.scale, 0.75);
  warmUp(controller, sample);
  assertEquals(feed(controller, state, sample, 30, 2600), [0.7]); // onto the grid
  assertEquals(feed(controller, state, sample, TARGET_MS, 30_000).at(-1), 0.75); // back to 0.75
  state.ceiling = 0.6;
  assert(controller.frame(sample));
  assertEquals(state.scale, 0.6);
  state.enabled = false;
  state.ceiling = 1;
  assert(controller.frame(sample));
  assertEquals(state.scale, 1);
  assert(controller.atFloor, "disabled counts as at the floor for Adaptive Quality");
});

Deno.test("dynamic resolution: reset returns to the ceiling and ignores the warm-up Frames", () => {
  const { state, controller, sample } = setup();
  warmUp(controller, sample);
  feed(controller, state, sample, 30, 5000);
  assert(state.scale < 1);
  controller.reset();
  assertEquals(state.scale, 1);
  sample.intervalMs = 200; // compile hitches
  for (let frame = 0; frame < DYNAMIC_RESOLUTION_WARMUP_FRAMES; frame++) {
    assertEquals(controller.frame(sample), false);
  }
  assertEquals(state.scale, 1);
});
