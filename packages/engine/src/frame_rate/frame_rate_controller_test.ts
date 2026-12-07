/**
 * The Frame Rate Cap (REN-31; M18 contract §7): the setting (`auto`, `display`, `60`, `30`), the
 * paused and unfocused limits, idle Edit Mode with render on demand, the 2 ms tolerance, TAE9047,
 * and the display rate estimate.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { DisplayRateEstimator } from "./display_rate_estimator.ts";
import {
  FRAME_CAP_TOLERANCE_MS,
  FrameRateController,
  type FrameRateHost,
  IDLE_AFTER_MS,
} from "./frame_rate_controller.ts";

function hostState(overrides: Partial<Record<keyof FrameRateHost, unknown>> = {}) {
  const state = {
    displayHz: 60,
    lowOnCoarsePointer: false,
    paused: false,
    focused: true,
    editing: false,
    ...overrides,
  };
  const host: FrameRateHost = {
    displayHz: () => state.displayHz as number,
    lowOnCoarsePointer: () => state.lowOnCoarsePointer as boolean,
    paused: () => state.paused as boolean,
    focused: () => state.focused as boolean,
    editing: () => state.editing as boolean,
  };
  return { state, host };
}

/** Runs a display of `hz` for `ms` and counts the worked callbacks. */
function workedFrames(controller: FrameRateController, hz: number, ms: number, start = 0): number {
  let worked = 0;
  const callbacks = Math.round((ms * hz) / 1000);
  for (let i = 0; i < callbacks; i++) if (controller.shouldWork(start + (i * 1000) / hz)) worked++;
  return worked;
}

Deno.test("the setting: auto and display follow the display, 60 and 30 cap it", () => {
  const { state, host } = hostState({ displayHz: 120 });
  const controller = new FrameRateController(undefined, host);
  assertEquals(controller.state, { cap: "auto", targetFps: 120, reason: "display" });
  controller.cap = "60";
  assertEquals(controller.state, { cap: "60", targetFps: 60, reason: "setting" });
  controller.cap = "30";
  assertEquals(controller.state.targetFps, 30);
  controller.cap = "display";
  assertEquals(controller.state, { cap: "display", targetFps: 120, reason: "display" });
  state.displayHz = 50;
  controller.cap = "60";
  assertEquals(controller.state, { cap: "60", targetFps: 50, reason: "display" }, "never above");
});

Deno.test("auto is 30 on low Quality with a coarse pointer", () => {
  const { state, host } = hostState({ lowOnCoarsePointer: true });
  const controller = new FrameRateController("auto", host);
  assertEquals(controller.state, { cap: "auto", targetFps: 30, reason: "setting" });
  controller.cap = "display";
  assertEquals(controller.state.targetFps, 60);
  state.lowOnCoarsePointer = false;
  controller.cap = "auto";
  assertEquals(controller.state.targetFps, 60);
});

Deno.test("paused and unfocused run at most 30 fps; the lowest rate wins", () => {
  const { state, host } = hostState({ displayHz: 144 });
  const controller = new FrameRateController("auto", host);
  state.paused = true;
  assertEquals(controller.state, { cap: "auto", targetFps: 30, reason: "paused" });
  state.paused = false;
  state.focused = false;
  assertEquals(controller.state, { cap: "auto", targetFps: 30, reason: "unfocused" });
  assert(controller.relaxed, "a background rate is relaxed (no Adaptive Quality step up)");
  controller.cap = "30";
  assertEquals(controller.state.reason, "setting", "already at 30: the setting is the reason");
  assert(!controller.relaxed);
  state.focused = true;
  controller.cap = "auto";
  assertEquals(controller.state.reason, "display");
  assert(!controller.relaxed);
});

Deno.test("worked Frames follow the target with the tolerance on a 60 Hz display", () => {
  const { state, host } = hostState();
  const controller = new FrameRateController("60", host);
  assertEquals(workedFrames(controller, 60, 1000), 60);
  controller.cap = "30";
  assertEquals(workedFrames(controller, 60, 1000, 1000), 30);
  state.paused = true;
  controller.cap = "display";
  assertEquals(workedFrames(controller, 60, 1000, 2000), 30);
  // Jitter within the tolerance still counts as the next Frame.
  const jitter = new FrameRateController("30", hostState().host);
  assert(jitter.shouldWork(0));
  assert(jitter.shouldWork(1000 / 30 - FRAME_CAP_TOLERANCE_MS + 0.1));
  assert(!jitter.shouldWork(1000 / 30 + 20));
  // Uncapped, every animation frame works, even an early one.
  const uncapped = new FrameRateController("display", hostState().host);
  assert(uncapped.shouldWork(0));
  assert(uncapped.shouldWork(5));
});

Deno.test("idle Edit Mode renders on activity and once per second", () => {
  const { state, host } = hostState({ editing: true });
  const controller = new FrameRateController("auto", host);
  // Active at first: full rate for the first second.
  assertEquals(workedFrames(controller, 60, IDLE_AFTER_MS), 60);
  assert(!controller.shouldWork(IDLE_AFTER_MS), "idle from here on");
  assertEquals(controller.state, { cap: "auto", targetFps: 1, reason: "idle" });
  // Idle: one Frame per second.
  assertEquals(workedFrames(controller, 60, 3000, IDLE_AFTER_MS + 1000 / 60), 3);
  // requestFrame wakes it: the next callback works, then a second of full rate.
  controller.requestFrame();
  assert(controller.shouldWork(4100));
  assertEquals(controller.state.reason, "display");
  assertEquals(workedFrames(controller, 60, 500, 4116), 30);
  state.editing = false;
  assertEquals(controller.state.reason, "display", "play mode is never idle");
});

Deno.test("an invalid cap is TAE9047 at construction and in the setter", () => {
  const { host } = hostState();
  assert(
    isToyArtError(assertThrows(() => new FrameRateController("120" as never, host)), "TAE9047"),
  );
  const controller = new FrameRateController(undefined, host);
  assert(isToyArtError(assertThrows(() => (controller.cap = "fast" as never)), "TAE9047"));
  assertEquals(controller.cap, "auto");
});

Deno.test("the display rate is the median of 60 animation-frame intervals", () => {
  const estimator = new DisplayRateEstimator();
  assertEquals(estimator.hz, 60);
  let t = 0;
  let recomputed = false;
  for (let i = 0; i <= 60; i++, t += 1000 / 144) recomputed = estimator.sample(t) || recomputed;
  assert(recomputed);
  assertEquals(estimator.hz, 144);
  // A long gap (hidden page) and a few outliers do not move the median.
  estimator.sample(t + 5000);
  t += 5000;
  for (let i = 0; i < 60; i++) {
    t += i % 10 === 0 ? 40 : 1000 / 120;
    estimator.sample(t);
  }
  assertEquals(estimator.hz, 120);
  estimator.reset();
  assertEquals(estimator.sample(t + 1), false);
});
