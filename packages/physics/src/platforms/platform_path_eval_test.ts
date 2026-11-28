import { assertAlmostEquals, assertEquals } from "@std/assert";
import { createData, type DeepPartial, quat, type TickTime, type Vec3 } from "@toyart/core";
import { PlatformPath } from "../components/platform_path.ts";
import {
  advancePlatformPath,
  easeInOutSine,
  samplePlatformPath,
  spinPlatformRotation,
  stepPlatformPath,
} from "./platform_path_eval.ts";

type PathData = ReturnType<typeof createData<typeof PlatformPath.fields>>;

function path(patch: DeepPartial<PathData>): PathData {
  return createData(PlatformPath.fields, patch);
}

/** Tick time at 60 Hz; `delta` (what the path integrates over) may differ to make steps exact. */
function time(tick: number, delta = 1 / 60): TickTime {
  const fixedDelta = 1 / 60;
  return { tick, fixedDelta, delta, elapsed: tick * fixedDelta };
}

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const square = [v(0, 0, 0), v(4, 0, 0), v(4, 0, 4), v(0, 0, 4)];

Deno.test("samplePlatformPath eases per segment and clamps pingPong/once progress", () => {
  const p = path({ points: [v(0, 0, 0), v(2, 0, 0), v(2, 4, 0)], mode: "pingPong" });
  const out = v(9, 9, 9);
  assertEquals(samplePlatformPath(out, p, 0), v(0, 0, 0));
  assertAlmostEquals(samplePlatformPath(out, p, 0.25).x, 2 * easeInOutSine(0.25), 1e-12);
  assertEquals(samplePlatformPath(out, p, 1), v(2, 0, 0));
  assertAlmostEquals(samplePlatformPath(out, p, 1.5).y, 2, 1e-12);
  assertEquals(samplePlatformPath(out, p, 2), v(2, 4, 0));
  assertEquals(samplePlatformPath(out, p, 7), v(2, 4, 0));
  assertEquals(samplePlatformPath(out, p, -1), v(0, 0, 0));
  const linear = path({ points: [v(0, 0, 0), v(2, 0, 0)], ease: "linear" });
  assertAlmostEquals(samplePlatformPath(out, linear, 0.25).x, 0.5, 1e-12);
});

Deno.test("a loop path samples the closing segment and wraps at points.length", () => {
  const p = path({ points: square, mode: "loop", ease: "linear" });
  const out = v(0, 0, 0);
  assertEquals(samplePlatformPath(out, p, 3.5), v(0, 0, 2));
  assertEquals(samplePlatformPath(out, p, 4), v(0, 0, 0));
  assertEquals(samplePlatformPath(out, p, 4.25), samplePlatformPath(v(0, 0, 0), p, 0.25));
  assertEquals(samplePlatformPath(out, p, -0.5), v(0, 0, 2));
});

Deno.test("fewer than 2 points: no translation", () => {
  const out = v(1, 2, 3);
  assertEquals(samplePlatformPath(out, path({ points: [] }), 0.5), v(1, 2, 3));
  assertEquals(samplePlatformPath(out, path({ points: [v(5, 5, 5)] }), 0.5), v(5, 5, 5));
});

Deno.test("advance moves speed·dt meters per Tick along the segment", () => {
  const p = path({ points: [v(0, 0, 0), v(4, 0, 0)], speed: 2, pauseSeconds: 0 });
  advancePlatformPath(p, time(0));
  assertAlmostEquals(p.progress, 2 / 60 / 4, 1e-12);
});

Deno.test("pingPong reverses at both ends and pauses at each waypoint", () => {
  // 1 m/s with dt 0.125 s: exactly 0.125 per Tick; the pause is 0.5 s = 30 Ticks at 60 Hz.
  const p = path({ points: [v(0, 0, 0), v(1, 0, 0)], speed: 1, pauseSeconds: 0.5 });
  let tick = 0;
  while (p.progress < 1) advancePlatformPath(p, time(tick++, 0.125));
  assertEquals(tick, 8);
  assertEquals(p.progress, 1);
  assertEquals(p.direction, -1);
  assertEquals(p.pauseEndTick, 7 + 30);
  for (; tick < 37; tick++) advancePlatformPath(p, time(tick, 0.125));
  assertEquals(p.progress, 1);
  advancePlatformPath(p, time(37, 0.125));
  assertEquals(p.progress, 0.875);
  for (tick = 38; p.progress > 0; tick++) advancePlatformPath(p, time(tick, 0.125));
  assertEquals(p.direction, 1);
});

Deno.test("without a pause the remainder carries past a waypoint into the next segment", () => {
  const p = path({ points: [v(0, 0, 0), v(1, 0, 0), v(3, 0, 0)], speed: 60, pauseSeconds: 0 });
  // 1.5 m in one Tick: segment 0 (1 m) plus 0.5 m of segment 1 (2 m long).
  advancePlatformPath(p, time(0, 1.5 / 60));
  assertAlmostEquals(p.progress, 1.25, 1e-12);
});

Deno.test("loop wraps from points.length to 0 forward and from 0 to points.length backward", () => {
  const p = path({ points: square, mode: "loop", speed: 60, pauseSeconds: 0, progress: 3.75 });
  // Closing segment (4 m): 0.25 left = 1 m, then 1 m of segment 0 = 0.25.
  advancePlatformPath(p, time(0, 2 / 60));
  assertAlmostEquals(p.progress, 0.25, 1e-12);
  const back = path({
    points: square,
    mode: "loop",
    speed: 60,
    pauseSeconds: 0,
    progress: 0.25,
    direction: -1,
  });
  advancePlatformPath(back, time(0, 2 / 60));
  assertAlmostEquals(back.progress, 3.75, 1e-12);
  assertEquals(back.direction, -1);
});

Deno.test("once stops at the last point", () => {
  const p = path({ points: [v(0, 0, 0), v(1, 0, 0)], mode: "once", speed: 6, pauseSeconds: 0 });
  for (let tick = 0; tick < 30; tick++) advancePlatformPath(p, time(tick));
  assertEquals(p.progress, 1);
  assertEquals(p.direction, 1);
});

Deno.test("speed 0 leaves progress to tweens and pauses hold the progress", () => {
  const p = path({ points: [v(0, 0, 0), v(1, 0, 0)], speed: 0, progress: 0.4 });
  advancePlatformPath(p, time(0));
  assertEquals(p.progress, 0.4);
  const paused = path({ points: [v(0, 0, 0), v(1, 0, 0)], progress: 0.4, pauseEndTick: 5 });
  advancePlatformPath(paused, time(4));
  assertEquals(paused.progress, 0.4);
  advancePlatformPath(paused, time(5));
  assertAlmostEquals(paused.progress, 0.4 + 2 / 60, 1e-12);
});

Deno.test("spin integrates degrees per second about World axes", () => {
  const rotation = quat.identity();
  for (let i = 0; i < 60; i++) spinPlatformRotation(rotation, v(0, 45, 0), { delta: 1 / 60 });
  assertAlmostEquals(quat.yawOf(rotation), Math.PI / 4, 1e-9);
  assertAlmostEquals(Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w), 1, 1e-12);
  const still = quat.identity();
  assertEquals(spinPlatformRotation(still, v(0, 0, 0), { delta: 1 }), quat.identity());
});

Deno.test("stepPlatformPath writes position and rotation; spin-only paths keep the position", () => {
  const transform = { position: v(7, 7, 7), rotation: quat.identity() };
  const p = path({ points: [v(0, 0, 0), v(1, 0, 0)], speed: 6, ease: "linear", pauseSeconds: 0 });
  stepPlatformPath(p, transform, time(0));
  assertAlmostEquals(transform.position.x, 0.1, 1e-12);
  const spinOnly = { position: v(7, 7, 7), rotation: quat.identity() };
  stepPlatformPath(path({ spinDegPerS: v(0, 90, 0) }), spinOnly, time(0, 1));
  assertEquals(spinOnly.position, v(7, 7, 7));
  assertAlmostEquals(quat.yawOf(spinOnly.rotation), Math.PI / 2, 1e-12);
});
