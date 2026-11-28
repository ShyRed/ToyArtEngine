import { assertAlmostEquals, assertEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import type { StylePreset } from "@toyart/style";
import { avoidCollision, followPose } from "./follow_pose.ts";
import { CAMERA_RIG_DEFAULTS } from "./rig_defaults.ts";
import { threeQuarterPose } from "./three_quarter_pose.ts";

const FOLLOW = CAMERA_RIG_DEFAULTS.follow;

function pose() {
  return { position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: 0 } };
}

function assertVec(actual: Vec3, expected: Vec3, epsilon = 1e-9) {
  assertAlmostEquals(actual.x, expected.x, epsilon);
  assertAlmostEquals(actual.y, expected.y, epsilon);
  assertAlmostEquals(actual.z, expected.z, epsilon);
}

Deno.test("followPose: the follow defaults sit 6 m back along 20° on the +Z side at yaw 0", () => {
  const out = pose();
  followPose(out, { x: 1, y: 0.5, z: 2 }, 0, 20, 6);
  const rad = 20 * Math.PI / 180;
  assertVec(out.target, { x: 1, y: 0.5, z: 2 });
  assertVec(out.position, { x: 1, y: 0.5 + 6 * Math.sin(rad), z: 2 + 6 * Math.cos(rad) });
});

Deno.test("followPose: distance is measured along the view; yaw +90° moves the camera to +X", () => {
  const out = pose();
  const aim = { x: -3, y: 1, z: 4 };
  followPose(out, aim, 90, 35, 8);
  const dx = out.position.x - aim.x;
  const dy = out.position.y - aim.y;
  const dz = out.position.z - aim.z;
  assertAlmostEquals(Math.hypot(dx, dy, dz), 8, 1e-9);
  assertAlmostEquals(Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI, 35, 1e-9);
  assertAlmostEquals(dz, 0, 1e-9);
  assertEquals(dx > 0, true);
});

Deno.test("followPose: same yaw convention as threeQuarterPose", () => {
  const camera = { yawDeg: 15, pitchDeg: 52, distance: 28 } as StylePreset["camera"];
  const a = pose();
  const b = pose();
  threeQuarterPose(a, { x: 2, y: 0.5, z: -1 }, camera, 1.5, 30);
  followPose(b, { x: 2, y: 0.5, z: -1 }, 45, 52, 42);
  assertVec(b.position, a.position);
  assertVec(b.target, a.target);
});

Deno.test("followPose: the aim object may also be the output target", () => {
  const out = pose();
  out.target.x = 4;
  followPose(out, out.target, 0, 0, 5);
  assertVec(out.target, { x: 4, y: 0, z: 0 });
  assertVec(out.position, { x: 4, y: 0, z: 5 });
});

Deno.test("avoidCollision: no hit keeps the desired distance", () => {
  assertEquals(avoidCollision(6, 6, null, 1 / 60, FOLLOW), 6);
});

Deno.test("avoidCollision: a hit pulls in at once to hit − margin", () => {
  assertAlmostEquals(avoidCollision(6, 6, 3, 1 / 60, FOLLOW), 2.95, 1e-12);
});

Deno.test("avoidCollision: never closer than minDistance (0.6 m)", () => {
  assertEquals(avoidCollision(6, 6, 0.1, 1 / 60, FOLLOW), 0.6);
  assertEquals(avoidCollision(6, 6, 0, 1 / 60, FOLLOW), 0.6);
});

Deno.test("avoidCollision: a desired distance below minDistance is kept", () => {
  assertEquals(avoidCollision(0.4, 0.4, null, 1 / 60, FOLLOW), 0.4);
});

Deno.test("avoidCollision: recovers outward at 4 m/s, never past the goal", () => {
  let distance = 2;
  distance = avoidCollision(distance, 6, null, 0.25, FOLLOW);
  assertAlmostEquals(distance, 3, 1e-12);
  distance = avoidCollision(distance, 6, 5.05, 0.25, FOLLOW);
  assertAlmostEquals(distance, 4, 1e-12);
  distance = avoidCollision(distance, 6, 5.05, 1, FOLLOW);
  assertAlmostEquals(distance, 5, 1e-12, "stops at hit − margin");
  distance = avoidCollision(distance, 6, null, 10, FOLLOW);
  assertEquals(distance, 6);
});

Deno.test("avoidCollision: no current distance (a snap) takes the goal at once", () => {
  assertEquals(avoidCollision(0, 6, null, 0, FOLLOW), 6);
  assertAlmostEquals(avoidCollision(0, 6, 4, 0, FOLLOW), 3.95, 1e-12);
});
