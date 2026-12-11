/**
 * The title backdrop (UI-22, M22 contract §13.2): which mode a Quality and a renderer get, the
 * orbit around the looked-at point at TITLE_ORBIT_DEG_PER_S of real time (and on the frozen render
 * time), the still backdrop holding the frame rate after a settled Frame, and stop() returning the
 * game camera and the free frame rate.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { ViewOverride } from "@toyart/render";
import {
  orbitPivot,
  orbitView,
  resolveTitleBackdrop,
  startTitleBackdrop,
  TITLE_ORBIT_DEG_PER_S,
  TITLE_STILL_SETTLE_FRAMES,
  titleOrbitAngle,
} from "./title_backdrop.ts";

const CAMERA: ViewOverride = {
  position: { x: 0, y: 10, z: 10 },
  yawDeg: 0,
  pitchDeg: 45,
  projection: "perspective",
  fovDeg: 60,
  orthoHeight: 10,
  near: 0.1,
  far: 500,
};

Deno.test("live by default; still at low Quality; none without a renderer or when asked", () => {
  assertEquals(resolveTitleBackdrop(undefined, "high", true), "live");
  assertEquals(resolveTitleBackdrop(undefined, "low", true), "still");
  assertEquals(resolveTitleBackdrop("live", "low", true), "still");
  assertEquals(resolveTitleBackdrop("still", "ultra", true), "still");
  assertEquals(resolveTitleBackdrop("none", "high", true), "none");
  assertEquals(resolveTitleBackdrop("live", "high", false), "none", "headless: plain backdrop");
});

Deno.test("Reduce motion turns a live backdrop still; still and none stay", () => {
  assertEquals(resolveTitleBackdrop(undefined, "high", true, true), "still");
  assertEquals(resolveTitleBackdrop("live", "ultra", true, true), "still");
  assertEquals(resolveTitleBackdrop("none", "high", true, true), "none");
  assertEquals(resolveTitleBackdrop("live", "high", false, true), "none");
  assertEquals(resolveTitleBackdrop("live", "high", true, false), "live");
});

Deno.test("live: Reduce motion turned on over the title holds the orbit angle", () => {
  const { host, overrides, flush } = backdropHost();
  let reduceMotion = false;
  const backdrop = startTitleBackdrop({ ...host, reduceMotion: () => reduceMotion }, "live");
  flush(0.016);
  flush(0.5);
  reduceMotion = true;
  flush(0.5);
  flush(0.5);
  assertAlmostEquals(backdrop.elapsedS, 0.5, 1e-9, "the angle stopped where it was");
  assertEquals(overrides.at(-1)!.yawDeg, 0.5 * TITLE_ORBIT_DEG_PER_S);
  reduceMotion = false;
  flush(0.5);
  assertAlmostEquals(backdrop.elapsedS, 1, 1e-9, "it turns on again from there");
  backdrop.stop();
});

Deno.test("the orbit turns about the looked-at point and keeps looking at it", () => {
  const pivot = orbitPivot(CAMERA);
  assertAlmostEquals(pivot.x, 0, 1e-9);
  assertAlmostEquals(pivot.y, 0, 1e-9, "the pivot is on the ground");
  assertAlmostEquals(pivot.z, 0, 1e-9);
  const turned = orbitView(CAMERA, pivot, 90);
  assertAlmostEquals(turned.position.x, 10, 1e-9);
  assertAlmostEquals(turned.position.z, 0, 1e-9);
  assertEquals(turned.position.y, CAMERA.position.y);
  assertEquals(turned.yawDeg, 90);
  assertEquals(turned.pitchDeg, CAMERA.pitchDeg);
  assertEquals(titleOrbitAngle(10), 10 * TITLE_ORBIT_DEG_PER_S);
  assert(titleOrbitAngle(1000) < 360);
});

/** A fake renderer and frame rate around a real ui schedule. */
function backdropHost(frozenAtS: number | null = null) {
  let reads: (() => void)[] = [];
  const schedule = {
    read: (read: () => void) => void reads.push(read),
    write: (write: () => void) => write(),
  };
  const overrides: (ViewOverride | null)[] = [];
  const holds = { taken: 0, released: 0, requested: 0 };
  let realDelta = 0;
  const host = {
    schedule,
    realDelta: () => realDelta,
    view: {
      currentView: () => CAMERA,
      setViewOverride: (view: ViewOverride | null) => void overrides.push(view),
      time: { frozen: frozenAtS !== null, nowS: frozenAtS ?? 0 },
    },
    frameRate: {
      holdStill() {
        holds.taken += 1;
        return () => void (holds.released += 1);
      },
      requestFrame: () => void (holds.requested += 1),
    },
  };
  const flush = (seconds: number) => {
    realDelta = seconds;
    const queued = reads;
    reads = [];
    for (const read of queued) read();
  };
  return { host, overrides, holds, flush };
}

Deno.test("live: the camera orbits by real time and stop() returns the game camera", () => {
  const { host, overrides, flush } = backdropHost();
  const backdrop = startTitleBackdrop(host, "live");
  flush(0.016); // captures the game camera
  assertEquals(overrides.length, 0);
  flush(0.5);
  flush(0.5);
  assertAlmostEquals(backdrop.elapsedS, 1, 1e-9);
  assertEquals(overrides.at(-1)!.yawDeg, TITLE_ORBIT_DEG_PER_S);
  backdrop.stop();
  backdrop.stop();
  assertEquals(overrides.at(-1), null, "the game camera is back");
  const count = overrides.length;
  flush(0.5);
  assertEquals(overrides.length, count, "a stopped backdrop no longer runs");
});

Deno.test("live with a frozen render clock: the angle follows the frozen time", () => {
  const { host, overrides, flush } = backdropHost(5);
  startTitleBackdrop(host, "live");
  flush(0.016);
  flush(0.5);
  flush(0.5);
  assertEquals(overrides.at(-1)!.yawDeg, 5 * TITLE_ORBIT_DEG_PER_S, "repeatable captures");
});

Deno.test("still: a settled Frame, then the frame rate holds until stop()", () => {
  const { host, holds, overrides, flush } = backdropHost();
  const backdrop = startTitleBackdrop(host, "still");
  for (let i = 0; i < TITLE_STILL_SETTLE_FRAMES + 2; i++) flush(0.016);
  assertEquals(holds.taken, 1);
  assertEquals(holds.requested, TITLE_STILL_SETTLE_FRAMES - 1);
  assertEquals(overrides.length, 0, "the still backdrop keeps the game camera");
  backdrop.stop();
  backdrop.stop();
  assertEquals(holds.released, 1);
});

Deno.test("still follows the Room: online it holds nothing, offline it holds again", () => {
  const { host, holds, flush } = backdropHost();
  const listeners = new Set<() => void>();
  const room = {
    status: "connected",
    onChange(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const setStatus = (status: string) => {
    room.status = status;
    for (const listener of listeners) listener();
  };
  const backdrop = startTitleBackdrop({ ...host, room }, "still");
  for (let i = 0; i < TITLE_STILL_SETTLE_FRAMES + 2; i++) flush(0.016);
  assertEquals(holds.taken, 0, "connected: no hold");
  setStatus("offline");
  for (let i = 0; i < TITLE_STILL_SETTLE_FRAMES + 2; i++) flush(0.016);
  assertEquals(holds.taken, 1, "offline: a settled Frame, then the hold");
  setStatus("reconnecting");
  assertEquals(holds.released, 1, "online again: released at once");
  setStatus("connected");
  flush(0.016);
  assertEquals([holds.taken, holds.released], [1, 1]);
  backdrop.stop();
  assertEquals(listeners.size, 0, "stop() stops following the Room");
  setStatus("offline");
  for (let i = 0; i < TITLE_STILL_SETTLE_FRAMES + 2; i++) flush(0.016);
  assertEquals(holds.taken, 1, "a stopped backdrop takes no hold");
});

Deno.test("none drives nothing", () => {
  const { host, holds, overrides, flush } = backdropHost();
  const backdrop = startTitleBackdrop(host, "none");
  flush(1);
  backdrop.stop();
  assertEquals([holds.taken, overrides.length], [0, 0]);
});
