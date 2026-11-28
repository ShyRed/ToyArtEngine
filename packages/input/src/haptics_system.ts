/**
 * System `input.haptics` (postRender, every Game kind; M02 contract §9.3): takes the strongest
 * queued haptic request of this Frame, scales it by `intensity` and plays it on the last-used
 * device, then clears the queue. Headless: nothing is dispatched. The dispatch itself lives in
 * `HapticsRuntime.dispatchFrame` (`haptics.ts`).
 *
 * @module
 */

import { defineSystem } from "@toyart/core";
import type { HapticsRuntime } from "./haptics.ts";

/** input.haptics: at most one strongest effect per Frame. */
export const hapticsSystem = defineSystem({
  phase: "postRender",
  doc: "Plays the strongest haptic request of this Frame on the last-used device.",
  run(world) {
    (world.resource("haptics") as HapticsRuntime).dispatchFrame();
  },
});
