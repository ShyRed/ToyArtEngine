/**
 * The Frame Rate Cap (REN-31; M18 contract §7): the setting (`auto`, `display`, `60`, `30`), the
 * paused and unfocused limits, idle Edit Mode with render on demand, the 2 ms tolerance, TAE9047,
 * and the display rate estimate.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import {
  DISPLAY_RATE_FALL_WINDOWS,
  DISPLAY_RATE_SAMPLES,
  DisplayRateEstimator,
} from "./display_rate_estimator.ts";
import {
  FRAME_CAP_TOLERANCE_MS,
  FrameRateController,
  type FrameRateHost,
  holdsPause,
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

Deno.test("a cap the display period does not divide still averages the target", () => {
  const cases: readonly [displayHz: number, cap: "60" | "30", target: number][] = [
    [75, "60", 60],
    [90, "60", 60],
    [100, "60", 60],
    [144, "60", 60],
    [75, "30", 30],
    [144, "30", 30],
  ];
  for (const [displayHz, cap, target] of cases) {
    const { host } = hostState({ displayHz });
    const controller = new FrameRateController(cap, host);
    const worked = workedFrames(controller, displayHz, 10_000);
    assert(Math.abs(worked - target * 10) <= 1, `${displayHz} Hz, cap ${cap}: ${worked} in 10 s`);
    assertEquals(controller.state.targetFps, target);
  }
});

Deno.test("paused at 75 Hz averages the 30 fps background rate", () => {
  const { host } = hostState({ displayHz: 75, paused: true });
  const controller = new FrameRateController("auto", host);
  assert(Math.abs(workedFrames(controller, 75, 10_000) - 300) <= 1);
});

Deno.test("a capped schedule re-anchors after a stall instead of catching up", () => {
  const { host } = hostState({ displayHz: 120 });
  const controller = new FrameRateController("60", host);
  assert(controller.shouldWork(0));
  assert(controller.shouldWork(1000 / 60));
  // A 200 ms stall: one Frame works, then the next is a whole period later, not a burst.
  assert(controller.shouldWork(200));
  assert(!controller.shouldWork(200 + 1000 / 120));
  assert(controller.shouldWork(200 + 1000 / 60));
});

Deno.test("only pausing Tick holds count as paused; the kit hit-stop keeps the frame rate", () => {
  assertEquals(holdsPause([]), false);
  assertEquals(holdsPause(["kit.hitStop"]), false);
  assertEquals(holdsPause(["kit.hitStop", "level:yard"]), true);
  assertEquals(holdsPause(["editor"]), true);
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
  // The Game's option stays known for the setting's "auto" after the Player changed the cap.
  const optioned = new FrameRateController("30", host);
  optioned.cap = "60";
  assertEquals([optioned.cap, optioned.optionCap], ["60", "30"]);
});

/** Feeds `windows` windows of 60 intervals of `intervalMs`; returns the time after them. */
function feed(estimator: DisplayRateEstimator, t: number, intervalMs: number, windows: number) {
  for (let i = 0; i < windows * DISPLAY_RATE_SAMPLES; i++) estimator.sample(t += intervalMs);
  return t;
}

/** An estimator that measured `hz` already; returns it and the time. */
function measured(hz: number): { estimator: DisplayRateEstimator; t: number } {
  const estimator = new DisplayRateEstimator();
  estimator.sample(0);
  const t = feed(estimator, 0, 1000 / hz, 1);
  assertEquals(estimator.hz, hz);
  return { estimator, t };
}

Deno.test("a Game that overruns its vsync does not lower the display rate at once", () => {
  // 60 Hz display, the Game takes two vsyncs per Frame: the estimate holds 60 while Dynamic
  // Resolution and Adaptive Quality judge 33 ms Frames against 16.7 ms.
  const { estimator, t } = measured(60);
  const after = feed(estimator, t, 1000 / 30, DISPLAY_RATE_FALL_WINDOWS - 1);
  assertEquals(estimator.hz, 60);
  // A Game that sometimes fits one vsync shows the display through its shortest intervals.
  let time = after;
  for (let i = 0; i < 5 * DISPLAY_RATE_SAMPLES; i++) {
    estimator.sample(time += i % 6 === 0 ? 1000 / 60 : 1000 / 30);
  }
  assertEquals(estimator.hz, 60);
  // Sustained for DISPLAY_RATE_FALL_WINDOWS windows: the display really runs at 30 Hz.
  feed(estimator, time, 1000 / 30, DISPLAY_RATE_FALL_WINDOWS);
  assertEquals(estimator.hz, 30);
});

Deno.test("a monitor change to a rate that is not a divisor is taken at once; faster at once", () => {
  const { estimator, t } = measured(144);
  const after = feed(estimator, t, 1000 / 60, 1);
  assertEquals(estimator.hz, 60, "144 → 60 Hz is another display");
  feed(estimator, after, 1000 / 120, 1);
  assertEquals(estimator.hz, 120);
});

Deno.test("the display rate comes from the shortest animation-frame intervals", () => {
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
