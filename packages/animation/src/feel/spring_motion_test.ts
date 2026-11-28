import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Vec2 } from "@toyart/core";
import { dioramaPreset } from "@toyart/style";
import {
  followThroughTarget,
  jiggleKick,
  jiggleScaleY,
  leanTarget,
  springStep2,
  tiltToward,
} from "./spring_motion.ts";

const EPS = 1e-9;
const DT = 1 / 60;
const springs = dioramaPreset.animation.springs;

/** The top of an upright toy (+Y) after a small ground tilt: its horizontal offset (x, z). */
function topOffset(tilt: Vec2): { x: number; z: number } {
  // Small-angle rotation vector (deg about world X, world Z) applied to +Y: ω × (0, 1, 0).
  const wx = tilt.x * Math.PI / 180;
  const wz = tilt.y * Math.PI / 180;
  return { x: -wz, z: wx };
}

Deno.test("a tilt toward a direction moves the top of the toy that way", () => {
  const tilt = tiltToward({ x: 0, y: 0 }, 1, 0, 10);
  const top = topOffset(tilt);
  assert(top.x > 0 && Math.abs(top.z) < EPS);
  const forward = topOffset(tiltToward({ x: 0, y: 0 }, 0, -1, 10));
  assert(forward.z < 0 && Math.abs(forward.x) < EPS);
  assertEquals(tiltToward({ x: 1, y: 1 }, 0, 0, 10), { x: 0, y: 0 });
});

Deno.test("lean target: maxDeg at full speed toward the velocity, half at half speed", () => {
  const out = { x: 0, y: 0 };
  const still = { x: 0, y: 0, z: 0 };
  leanTarget(out, { x: 6, y: 0, z: 0 }, still, 6, 9, 6);
  assertAlmostEquals(Math.hypot(out.x, out.y), 6, EPS);
  assert(topOffset(out).x > 0, "leans into +X movement");
  leanTarget(out, { x: 3, y: 0, z: 0 }, still, 6, 9, 6);
  assertAlmostEquals(Math.hypot(out.x, out.y), 3, EPS);
  leanTarget(out, { x: 12, y: 0, z: 0 }, still, 6, 9, 6);
  assertAlmostEquals(Math.hypot(out.x, out.y), 6, EPS, "never past maxDeg");
});

Deno.test("lean target: a skid (|a| > 15 m/s² against the velocity) leans back by skidDeg", () => {
  const out = { x: 0, y: 0 };
  leanTarget(out, { x: 5, y: 0, z: 0 }, { x: -20, y: 0, z: 0 }, 6, 9, 6);
  assertAlmostEquals(Math.hypot(out.x, out.y), 9, EPS);
  assert(topOffset(out).x < 0, "leans back against +X movement");
  // Braking gently is no skid.
  leanTarget(out, { x: 5, y: 0, z: 0 }, { x: -10, y: 0, z: 0 }, 6, 9, 6);
  assert(topOffset(out).x > 0);
  // Hard acceleration along the velocity is no skid either.
  leanTarget(out, { x: 5, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }, 6, 9, 6);
  assert(topOffset(out).x > 0);
});

Deno.test("jiggle: kicked by Δvy / dt · 0.01, scale 1 + clamp(value, ±amount) · E", () => {
  assertAlmostEquals(jiggleKick(-6, DT), -3.6, EPS);
  assertEquals(jiggleKick(1, 0), 0);
  assertAlmostEquals(jiggleScaleY(0.03, 0.06, 1), 1.03, EPS);
  assertAlmostEquals(jiggleScaleY(0.5, 0.06, 1), 1.06, EPS);
  assertAlmostEquals(jiggleScaleY(-0.5, 0.06, 0.6), 1 - 0.036, EPS);
});

Deno.test("follow-through target lags behind the parent's acceleration, clamped to maxDeg", () => {
  const out = { x: 0, y: 0 };
  followThroughTarget(out, { x: 10, y: 0, z: 0 }, 25, 1);
  assertAlmostEquals(Math.hypot(out.x, out.y), 15, EPS);
  assert(topOffset(out).x < 0, "the part tips back against +X acceleration");
  followThroughTarget(out, { x: 100, y: 0, z: 0 }, 25, 0.6);
  assertAlmostEquals(Math.hypot(out.x, out.y), 15, EPS, "25 deg x E 0.6");
});

Deno.test("follow-through lags its parent by 1-3 Frames of 60 Hz (bouncy spring)", () => {
  const angle = { x: 0, y: 0 };
  const velocity = { x: 0, y: 0 };
  const goal = followThroughTarget({ x: 0, y: 0 }, { x: 10, y: 0, z: 0 }, 25, 1);
  const third = Math.hypot(goal.x, goal.y) / 3;
  const reached: number[] = [];
  for (let frame = 1; frame <= 6; frame++) {
    springStep2(angle, velocity, goal, springs.bouncy, { dt: DT });
    reached.push(Math.hypot(angle.x, angle.y));
  }
  assert(reached[0] < third, `frame 1 must still lag: ${reached[0]}`);
  const crossing = reached.findIndex((value) => value >= third) + 1;
  assert(crossing >= 1 && crossing <= 3, `a third of the target after ${crossing} Frames`);
});

Deno.test("springStep2 settles on the target", () => {
  const angle = { x: 0, y: 0 };
  const velocity = { x: 0, y: 0 };
  const goal = { x: 4, y: -2 };
  for (let i = 0; i < 300; i++) springStep2(angle, velocity, goal, springs.snappy, { dt: DT });
  assertAlmostEquals(angle.x, 4, 1e-6);
  assertAlmostEquals(angle.y, -2, 1e-6);
});
