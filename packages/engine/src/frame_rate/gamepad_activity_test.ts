/**
 * Gamepad activity under `holdStill()` (M22 §13.2): pads raise no DOM events, so the browser loop
 * polls them while held still; a press, a held stick and a release each work a Frame, a resting
 * pad (triggers resting at -1 included) works none, and a toast keeps a background cadence.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { GamepadLike } from "@toyart/input";
import {
  BACKGROUND_FPS,
  FrameRateController,
  type FrameRateHost,
} from "./frame_rate_controller.ts";
import { GamepadActivity } from "./gamepad_activity.ts";

interface ScriptedPad extends GamepadLike {
  axes: number[];
  buttons: { pressed: boolean; value: number }[];
}

function scriptedPad(axes: number[] = [0, 0, 0, 0]): ScriptedPad {
  return {
    connected: true,
    mapping: "standard",
    axes,
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
}

function host(uiBusy = () => false): FrameRateHost {
  return {
    displayHz: () => 60,
    lowOnCoarsePointer: () => false,
    paused: () => false,
    focused: () => true,
    editing: () => false,
    uiBusy,
  };
}

/**
 * The browser loop's order per animation frame (`browser_game_handle.ts` #startLoop): poll the
 * pads while held still, then ask the controller. Returns the worked timestamps.
 */
function run(
  controller: FrameRateController,
  activity: GamepadActivity,
  pads: (GamepadLike | null)[],
  from: number,
  ms: number,
): number[] {
  const frames: number[] = [];
  for (let t = from; t < from + ms; t += 1000 / 60) {
    if (controller.heldStill && activity.poll(pads)) controller.noteActivity();
    if (controller.shouldWork(t)) frames.push(t);
  }
  return frames;
}

Deno.test("a pad press under holdStill works a Frame, its release one more", () => {
  const controller = new FrameRateController(undefined, host());
  const activity = new GamepadActivity();
  const pad = scriptedPad();
  const pads = [pad];
  const release = controller.holdStill();
  run(controller, activity, pads, 0, 100); // the first Frame and the pad appearing
  assertEquals(run(controller, activity, pads, 100, 1000).length, 0, "a resting pad works none");
  pad.buttons[13] = { pressed: true, value: 1 }; // D-pad down
  const pressed = run(controller, activity, pads, 1100, 50);
  assertEquals(pressed.length, 3, "a held button keeps every animation frame working");
  pad.buttons[13] = { pressed: false, value: 0 };
  assertEquals(run(controller, activity, pads, 1150, 500).length, 1, "the release works once");
  release();
});

Deno.test("a stick past the dead zone works Frames; a trigger resting at -1 does not", () => {
  const controller = new FrameRateController(undefined, host());
  const activity = new GamepadActivity();
  const pad = scriptedPad([0, 0, 0, 0, -1, -1]);
  const pads = [pad];
  const release = controller.holdStill();
  run(controller, activity, pads, 0, 100);
  assertEquals(run(controller, activity, pads, 100, 500).length, 0);
  pad.axes[1] = 0.1; // drift
  assertEquals(run(controller, activity, pads, 600, 500).length, 0, "drift works none");
  pad.axes[1] = 0.9; // stick down, held
  assertEquals(run(controller, activity, pads, 1100, 100).length, 6);
  pad.axes[1] = 0;
  assertEquals(run(controller, activity, pads, 1200, 500).length, 1);
  release();
});

Deno.test("a pad connected while held still works a Frame; one that is gone works none", () => {
  const controller = new FrameRateController(undefined, host());
  const activity = new GamepadActivity();
  const pads: (GamepadLike | null)[] = [];
  const release = controller.holdStill();
  run(controller, activity, pads, 0, 100);
  assertEquals(run(controller, activity, pads, 100, 500).length, 0);
  pads.push(scriptedPad([0, 0, 0, 0, -1, -1]));
  assertEquals(run(controller, activity, pads, 600, 500).length, 1, "connecting");
  pads[0] = null;
  assertEquals(run(controller, activity, pads, 1100, 500).length, 1, "disconnecting");
  assertEquals(run(controller, activity, pads, 1600, 500).length, 0);
  release();
});

Deno.test("a busy ui keeps a held-still loop at the background cadence", () => {
  let busy = false;
  const controller = new FrameRateController(undefined, host(() => busy));
  const activity = new GamepadActivity();
  const release = controller.holdStill();
  run(controller, activity, [], 0, 100);
  assertEquals(run(controller, activity, [], 100, 1000).length, 0);
  busy = true; // a toast shows: it must expire on a flushed Frame
  const frames = run(controller, activity, [], 1100, 1000).length;
  assert(
    frames >= BACKGROUND_FPS - 2 && frames <= BACKGROUND_FPS,
    `${frames} Frames in 1 s`,
  );
  assertEquals(controller.state.reason, "still");
  busy = false;
  assertEquals(run(controller, activity, [], 2100, 1000).length, 0);
  release();
});

Deno.test("pads are not polled when nothing holds the loop still", () => {
  const controller = new FrameRateController(undefined, host());
  assertEquals(controller.heldStill, false);
  const release = controller.holdStill();
  assert(controller.heldStill);
  release();
  assertEquals(controller.heldStill, false);
});
