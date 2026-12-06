/**
 * The resolution scale (M16 contract §17.4): clamping and snapping to 0.5–1 in steps of 0.05, the
 * scaled pixel ratio applied after the Quality Preset's cap, and `renderer.resolutionScale` on the
 * facade: kept before start and handed to a new backend, forwarded to a running backend at once
 * (no re-creation), never forwarded when unchanged.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { RendererFacade } from "../renderer_facade.ts";
import type { RenderBackend } from "./render_backend.ts";
import {
  cappedPixelRatio,
  clampResolutionScale,
  RESOLUTION_SCALE_MAX,
  RESOLUTION_SCALE_MIN,
  RESOLUTION_SCALE_STEP,
  scaledPixelRatio,
} from "./resolution_scale.ts";

/** Runs `run` with `globalThis.devicePixelRatio` set to `ratio`. */
function withDevicePixelRatio(ratio: number, run: () => void): void {
  const global = globalThis as { devicePixelRatio?: number };
  const previous = global.devicePixelRatio;
  global.devicePixelRatio = ratio;
  try {
    run();
  } finally {
    if (previous === undefined) delete global.devicePixelRatio;
    else global.devicePixelRatio = previous;
  }
}

/** A backend double that records `setResolutionScale` calls. */
function recordingBackend(calls: number[]): RenderBackend {
  return { setResolutionScale: (scale: number) => calls.push(scale) } as unknown as RenderBackend;
}

Deno.test("clampResolutionScale snaps to 0.05 steps inside 0.5..1", () => {
  assertEquals([RESOLUTION_SCALE_MIN, RESOLUTION_SCALE_MAX, RESOLUTION_SCALE_STEP], [0.5, 1, 0.05]);
  assertEquals(clampResolutionScale(0.75), 0.75);
  assertEquals(clampResolutionScale(0.62), 0.6);
  assertEquals(clampResolutionScale(0.63), 0.65);
  assertEquals(clampResolutionScale(0.2), 0.5);
  assertEquals(clampResolutionScale(3), 1);
  assertEquals(clampResolutionScale(Number.NaN), 1);
  for (let percent = 50; percent <= 100; percent += 5) {
    assertEquals(clampResolutionScale(percent / 100), percent / 100);
  }
});

Deno.test("the scale multiplies the device pixel ratio after the Quality cap", () => {
  withDevicePixelRatio(3, () => {
    assertEquals(cappedPixelRatio(2), 2);
    assertEquals(scaledPixelRatio(2, 0.5), 1);
    assertEquals(scaledPixelRatio(1.5, 1), 1.5);
  });
  withDevicePixelRatio(1, () => assertEquals(scaledPixelRatio(2, 0.75), 0.75));
});

Deno.test("renderer.resolutionScale is kept before start and handed to the backend", () => {
  const renderer = new RendererFacade("medium", 1);
  assertEquals(renderer.resolutionScale, 1);
  renderer.resolutionScale = 0.72;
  assertEquals(renderer.resolutionScale, 0.7, "snapped");
  const calls: number[] = [];
  renderer.backendInstance = recordingBackend(calls);
  assertEquals(calls, [0.7], "a new backend starts at the current scale");
  renderer.resolutionScale = 0.5;
  assertEquals(calls, [0.7, 0.5], "a running backend gets the change at once");
  renderer.backendInstance = null;
  renderer.resolutionScale = 1;
  const fresh: number[] = [];
  renderer.backendInstance = recordingBackend(fresh);
  assertEquals(fresh, [], "scale 1 is the backend default: nothing to hand over");
});
