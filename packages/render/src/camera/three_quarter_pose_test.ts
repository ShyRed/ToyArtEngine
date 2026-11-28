import { assertAlmostEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import type { StylePreset } from "@toyart/style";
import { threeQuarterPose } from "./three_quarter_pose.ts";

/** The Diorama camera values from the M01 contract §4 table. */
const dioramaCamera = {
  projection: "perspective",
  pitchDeg: 52,
  yawDeg: 0,
  rollDeg: 0,
  fovDeg: 22,
  distance: 28,
  lookAhead: 1.2,
  follow: { stiffness: 120, damping: 20, mass: 1 },
  near: 1,
  far: 120,
  deadZone: { width: 1.0, depth: 0.6 },
  targetHeight: 0.5,
} as StylePreset["camera"];

/** 28 m along a 52 degree pitch: vertical and horizontal parts. */
const DIORAMA_UP = 28 * Math.sin(52 * Math.PI / 180);
const DIORAMA_BACK = 28 * Math.cos(52 * Math.PI / 180);

function pose() {
  return { position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: 0 } };
}

function assertVec(actual: Vec3, expected: Vec3) {
  assertAlmostEquals(actual.x, expected.x, 1e-9);
  assertAlmostEquals(actual.y, expected.y, 1e-9);
  assertAlmostEquals(actual.z, expected.z, 1e-9);
}

Deno.test("threeQuarterPose: the Diorama pose sits 28 m back along a 52 degree pitch, on the +Z side", () => {
  const out = pose();
  threeQuarterPose(out, { x: 0, y: 0.5, z: 0 }, dioramaCamera, 1, 0);
  assertVec(out.target, { x: 0, y: 0.5, z: 0 });
  assertVec(out.position, { x: 0, y: 0.5 + DIORAMA_UP, z: DIORAMA_BACK });
  // The numbers, written out: 0.5 + 22.0643 m up and 17.2385 m back.
  assertAlmostEquals(out.position.y, 22.5643011, 1e-6);
  assertAlmostEquals(out.position.z, 17.2385213, 1e-6);
});

Deno.test("threeQuarterPose: the distance along the view direction is style distance times zoom", () => {
  const out = pose();
  const aim = { x: 3, y: 0.5, z: -7 };
  threeQuarterPose(out, aim, dioramaCamera, 2, 0);
  const dx = out.position.x - aim.x;
  const dy = out.position.y - aim.y;
  const dz = out.position.z - aim.z;
  assertAlmostEquals(Math.hypot(dx, dy, dz), 56, 1e-9);
  assertAlmostEquals(Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI, 52, 1e-9);
});

Deno.test("threeQuarterPose: +90 degrees of extra yaw moves the camera to the +X side", () => {
  const out = pose();
  threeQuarterPose(out, { x: 0, y: 0, z: 0 }, dioramaCamera, 1, 90);
  assertVec(out.position, { x: DIORAMA_BACK, y: DIORAMA_UP, z: 0 });
});

Deno.test("threeQuarterPose: style yaw and extra yaw add up", () => {
  const a = pose();
  const b = pose();
  threeQuarterPose(a, { x: 0, y: 0, z: 0 }, { ...dioramaCamera, yawDeg: 45 }, 1, 45);
  threeQuarterPose(b, { x: 0, y: 0, z: 0 }, dioramaCamera, 1, 90);
  assertVec(a.position, b.position);
});

Deno.test("threeQuarterPose: the aim object may also be the output target", () => {
  const out = pose();
  out.target.x = 1;
  out.target.y = 2;
  out.target.z = 3;
  threeQuarterPose(out, out.target, dioramaCamera, 1, 0);
  assertVec(out.target, { x: 1, y: 2, z: 3 });
  assertVec(out.position, { x: 1, y: 2 + DIORAMA_UP, z: 3 + DIORAMA_BACK });
});
