import { assertAlmostEquals } from "@std/assert";
import { quat, type Vec3 } from "@toyart/core";
import { carrierVelocity, carrierYawDelta, carryDelta } from "./carry.ts";

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

function assertVec(actual: Vec3, expected: Vec3, epsilon = 1e-12): void {
  assertAlmostEquals(actual.x, expected.x, epsilon, "x");
  assertAlmostEquals(actual.y, expected.y, epsilon, "y");
  assertAlmostEquals(actual.z, expected.z, epsilon, "z");
}

Deno.test("carryDelta of a translating carrier is its translation", () => {
  const identity = quat.identity();
  const out = carryDelta(v(0, 0, 0), v(3, 1, 2), v(0, 0, 0), identity, v(0.1, 0.2, -0.3), identity);
  assertVec(out, v(0.1, 0.2, -0.3));
});

Deno.test("carryDelta rotates the point about the carrier center", () => {
  const q0 = quat.identity();
  const q1 = quat.fromYaw(quat.identity(), Math.PI / 2);
  // A point 1 m in +X of the center turns 90° about +Y to -Z.
  const out = carryDelta(v(0, 0, 0), v(1, 0.5, 0), v(0, 0, 0), q0, v(0, 0, 0), q1);
  assertVec(out, v(-1, 0, -1));
  assertAlmostEquals(carrierYawDelta(q0, q1), Math.PI / 2, 1e-12);
});

Deno.test("carryDelta combines rotation from any start pose with translation", () => {
  const q0 = quat.fromYaw(quat.identity(), 0.3);
  const q1 = quat.fromYaw(quat.identity(), 0.3 + Math.PI);
  const out = carryDelta(v(0, 0, 0), v(2, 0, 0), v(1, 0, 0), q0, v(1, 1, 0), q1);
  // Half a turn about (1, 0, 0) maps x = 2 to x = 0, then up by 1.
  assertVec(out, v(-2, 1, 0));
});

Deno.test("carrierVelocity is carryDelta / dt and handles out aliasing p", () => {
  const p = v(1, 0, 0);
  const q0 = quat.identity();
  const q1 = quat.fromYaw(quat.identity(), 0.1);
  const expected = carryDelta(v(0, 0, 0), p, v(0, 0, 0), q0, v(0, 0.05, 0), q1);
  const out = carrierVelocity(p, p, v(0, 0, 0), q0, v(0, 0.05, 0), q1, 0.5);
  assertVec(out, v(expected.x / 0.5, expected.y / 0.5, expected.z / 0.5));
});
