/**
 * The title's backdrop (M22 contract §13.2, §17) on fakes of the renderer seams, the frame rate and
 * the ui schedule: the mode per Quality, the orbit math, the live camera circling from the game
 * camera of the last Frame and returning it on stop, and the still Frame held after it settled.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { UiSchedule } from "@toyart/engine";
import {
  type BackdropView,
  orbitPivot,
  orbitView,
  resolveTitleBackdrop,
  startTitleBackdrop,
  TITLE_ORBIT_DEG_PER_S,
  TITLE_STILL_SETTLE_FRAMES,
  type TitleBackdropSource,
} from "./title_backdrop.ts";

/** A view 10 m up and 10 m south of the origin, looking north and 45° down at the origin. */
const VIEW: BackdropView = {
  position: { x: 0, y: 10, z: 10 },
  yawDeg: 0,
  pitchDeg: 45,
  projection: "perspective",
  fovDeg: 40,
  orthoHeight: 10,
  near: 0.1,
  far: 200,
};

/** A ui schedule whose read callbacks run when `flush()` is called (one per Frame). */
function fakeSchedule(): UiSchedule & { flush(): void } {
  let reads: (() => void)[] = [];
  return {
    read: (read) => reads.push(read),
    write: (write) => write(),
    flush() {
      const now = reads;
      reads = [];
      for (const read of now) read();
    },
  };
}

/** Renderer and frame rate fakes recording what the backdrop does. */
function fakeSource(quality: "low" | "high") {
  const overrides: (BackdropView | null)[] = [];
  let holds = 0;
  let frames = 0;
  const source: TitleBackdropSource = {
    renderer: {
      quality,
      currentView: () => VIEW,
      setViewOverride: (view) => overrides.push(view),
    },
    frameRate: {
      holdStill: () => {
        holds++;
        return () => holds--;
      },
      requestFrame: () => frames++,
    },
  };
  return { source, overrides, holds: () => holds, frames: () => frames };
}

Deno.test("live at medium and above, still at low, none without the renderer seams", () => {
  assertEquals(resolveTitleBackdrop("high", true), "live");
  assertEquals(resolveTitleBackdrop("medium", true), "live");
  assertEquals(resolveTitleBackdrop("low", true), "still");
  assertEquals(resolveTitleBackdrop("high", false), "none");
  const headless = startTitleBackdrop({}, fakeSchedule(), () => 0);
  assertEquals(headless.mode, "none");
  headless.stop();
});

Deno.test("the orbit pivots where the view meets the floor and keeps looking at it", () => {
  const pivot = orbitPivot(VIEW);
  assertAlmostEquals(pivot.x, 0, 1e-9);
  assertAlmostEquals(pivot.y, 0, 1e-9);
  assertAlmostEquals(pivot.z, 0, 1e-9);
  const turned = orbitView(VIEW, pivot, 90);
  assertAlmostEquals(turned.position.x, 10, 1e-9); // a quarter turn counterclockwise from above
  assertAlmostEquals(turned.position.z, 0, 1e-9);
  assertEquals(turned.position.y, VIEW.position.y);
  assertEquals(turned.yawDeg, 90);
  assertEquals(turned.pitchDeg, VIEW.pitchDeg);
});

Deno.test("live: the camera circles at TITLE_ORBIT_DEG_PER_S on real time, stop returns it", () => {
  const { source, overrides } = fakeSource("high");
  const schedule = fakeSchedule();
  const backdrop = startTitleBackdrop(source, schedule, () => 0.5);
  assertEquals(backdrop.mode, "live");
  schedule.flush(); // takes the game camera of the last Frame
  assertEquals(overrides, []);
  schedule.flush();
  schedule.flush();
  assertEquals(backdrop.elapsedS, 1);
  const last = overrides.at(-1)!;
  assertEquals(last.yawDeg, TITLE_ORBIT_DEG_PER_S);
  backdrop.stop();
  assertEquals(overrides.at(-1), null, "the game camera again");
  const count = overrides.length;
  schedule.flush();
  assertEquals(overrides.length, count, "nothing after stop");
});

Deno.test("still at low: one settled Frame, then the frame rate holds until stop", () => {
  const { source, holds, frames, overrides } = fakeSource("low");
  const schedule = fakeSchedule();
  const backdrop = startTitleBackdrop(source, schedule, () => 0.5);
  assertEquals(backdrop.mode, "still");
  for (let i = 0; i < TITLE_STILL_SETTLE_FRAMES; i++) schedule.flush();
  assertEquals(holds(), 1);
  assert(frames() >= TITLE_STILL_SETTLE_FRAMES - 1, "asked for the settling Frames");
  assertEquals(overrides, [], "the still backdrop keeps the game camera");
  backdrop.stop();
  assertEquals(holds(), 0);
});

Deno.test("still while online: no hold, and it follows the Room status", () => {
  const { source, holds } = fakeSource("low");
  const listeners = new Set<() => void>();
  const room = {
    status: "connected" as "connected" | "reconnecting" | "offline",
    onChange(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const setStatus = (status: typeof room.status) => {
    room.status = status;
    for (const listener of listeners) listener();
  };
  const schedule = fakeSchedule();
  const backdrop = startTitleBackdrop({ ...source, room }, schedule, () => 0.5);
  assertEquals(backdrop.mode, "still");
  for (let i = 0; i < TITLE_STILL_SETTLE_FRAMES + 2; i++) schedule.flush();
  assertEquals(holds(), 0, "connected: the loop keeps working Ticks");
  setStatus("offline");
  for (let i = 0; i < TITLE_STILL_SETTLE_FRAMES + 2; i++) schedule.flush();
  assertEquals(holds(), 1, "offline: the still Frame holds");
  setStatus("reconnecting");
  assertEquals(holds(), 0, "online again: released at once");
  backdrop.stop();
  assertEquals(listeners.size, 0, "stop() stops following the Room");
});

Deno.test("Reduce motion: still from the start, and a live orbit holds its angle once turned on", () => {
  assertEquals(resolveTitleBackdrop("high", true, true), "still");
  assertEquals(
    startTitleBackdrop(fakeSource("high").source, fakeSchedule(), () => 0.5, () => true).mode,
    "still",
  );
  let reduce = false;
  const { source } = fakeSource("high");
  const schedule = fakeSchedule();
  const backdrop = startTitleBackdrop(source, schedule, () => 0.5, () => reduce);
  assertEquals(backdrop.mode, "live");
  schedule.flush(); // takes the game camera
  schedule.flush();
  assertEquals(backdrop.elapsedS, 0.5);
  reduce = true;
  schedule.flush();
  schedule.flush();
  assertEquals(backdrop.elapsedS, 0.5, "the orbit stops where it was");
  backdrop.stop();
});
