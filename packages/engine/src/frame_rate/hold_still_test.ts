/**
 * `game.frameRate.holdStill()` (M22 contract §13.2): while held the loop works only on
 * `requestFrame()` (reason `"still"`), holds nest, a release is idempotent, and releasing the last
 * hold works the next animation frame.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  BACKGROUND_FPS,
  FrameRateController,
  type FrameRateHost,
} from "./frame_rate_controller.ts";

const host: FrameRateHost = {
  displayHz: () => 60,
  lowOnCoarsePointer: () => false,
  paused: () => false,
  focused: () => true,
  editing: () => false,
};

/** The worked callbacks of a 60 Hz display between `from` and `from + ms`. */
function worked(controller: FrameRateController, from: number, ms: number): number[] {
  const frames: number[] = [];
  for (let t = from; t < from + ms; t += 1000 / 60) if (controller.shouldWork(t)) frames.push(t);
  return frames;
}

Deno.test("holdStill works only on requestFrame with reason still", () => {
  const controller = new FrameRateController(undefined, host);
  assertEquals(worked(controller, 0, 100).length, 6, "60 Hz before the hold");
  const release = controller.holdStill();
  assertEquals(controller.state.reason, "still");
  assert(controller.relaxed, "no Adaptive Quality headroom while still");
  assertEquals(worked(controller, 100, 1000).length, 0, "nothing without a request");
  controller.requestFrame();
  assertEquals(worked(controller, 1100, 500).length, 1, "one Frame per request");
  release();
  assertEquals(controller.state.reason, "display");
  assert(controller.shouldWork(1700), "the release works the next animation frame");
});

Deno.test("still holds nest and a release is idempotent", () => {
  const controller = new FrameRateController(undefined, host);
  controller.shouldWork(0);
  const first = controller.holdStill();
  const second = controller.holdStill();
  first();
  first();
  assertEquals(controller.state.reason, "still", "the second hold still counts");
  assertEquals(worked(controller, 20, 200).length, 0);
  second();
  assertEquals(controller.state.reason, "display");
});

Deno.test("the first Frame works even while still, so a still view is drawn", () => {
  const controller = new FrameRateController(undefined, host);
  const release = controller.holdStill();
  assert(controller.shouldWork(0));
  assertEquals(controller.shouldWork(16.7), false);
  release();
});

Deno.test("online a held-still loop still works at BACKGROUND_FPS, so Ticks drain Snapshots", () => {
  let online = true;
  const controller = new FrameRateController(undefined, { ...host, online: () => online });
  const release = controller.holdStill();
  assertEquals(controller.state.reason, "still");
  const frames = worked(controller, 0, 1000).length;
  assert(frames >= BACKGROUND_FPS - 1 && frames <= BACKGROUND_FPS + 1, `${frames} Frames online`);
  online = false;
  assertEquals(worked(controller, 1000, 1000).length, 0, "offline: nothing without a request");
  release();
});
