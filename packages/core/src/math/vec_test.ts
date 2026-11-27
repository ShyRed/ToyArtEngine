import { assert, assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import { vec2 } from "./vec2.ts";
import { vec3 } from "./vec3.ts";
import { quat } from "./quat.ts";

Deno.test("vec3 arithmetic writes into out and returns it", () => {
  const out = vec3.create();
  const a = vec3.create(1, 2, 3);
  const b = vec3.create(4, 5, 6);
  assertStrictEquals(vec3.add(out, a, b), out);
  assertEquals(out, { x: 5, y: 7, z: 9 });
  assertEquals(vec3.sub(vec3.create(), b, a), { x: 3, y: 3, z: 3 });
  assertEquals(vec3.scale(vec3.create(), a, 2), { x: 2, y: 4, z: 6 });
  assertEquals(vec3.addScaled(vec3.create(), a, b, 2), { x: 9, y: 12, z: 15 });
  assertEquals(vec3.lerp(vec3.create(), a, b, 0.5), { x: 2.5, y: 3.5, z: 4.5 });
  assertEquals(vec3.dot(a, b), 32);
  assertEquals(vec3.cross(vec3.create(), { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }), {
    x: 0,
    y: 0,
    z: 1,
  });
  // out may alias an input.
  vec3.add(a, a, b);
  assertEquals(a, { x: 5, y: 7, z: 9 });
});

Deno.test("vec3 lengths, distances and normalize", () => {
  assertEquals(vec3.length({ x: 3, y: 4, z: 0 }), 5);
  assertEquals(vec3.distance({ x: 1, y: 1, z: 1 }, { x: 1, y: 4, z: 5 }), 5);
  assertEquals(vec3.distanceXZ({ x: 0, y: 100, z: 0 }, { x: 3, y: -7, z: 4 }), 5);
  assertEquals(vec3.normalize(vec3.create(), { x: 0, y: 0, z: 2 }), { x: 0, y: 0, z: 1 });
  assertEquals(vec3.normalize(vec3.create(), { x: 0, y: 0, z: 0 }), { x: 0, y: 0, z: 0 });
  assert(vec3.equals({ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3 + 1e-12 }));
  assert(!vec3.equals({ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3.1 }));
  assert(vec3.equals({ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3.1 }, 0.2));
});

Deno.test("vec2 helpers and clampLength", () => {
  assertEquals(vec2.add(vec2.create(), { x: 1, y: 2 }, { x: 3, y: 4 }), { x: 4, y: 6 });
  assertEquals(vec2.length({ x: 3, y: 4 }), 5);
  assertEquals(vec2.normalize(vec2.create(), { x: 0, y: 5 }), { x: 0, y: 1 });
  const clamped = vec2.clampLength(vec2.create(), { x: 3, y: 4 }, 1);
  assertAlmostEquals(clamped.x, 0.6, 1e-12);
  assertAlmostEquals(clamped.y, 0.8, 1e-12);
  assertEquals(vec2.clampLength(vec2.create(), { x: 0.3, y: 0.4 }, 1), { x: 0.3, y: 0.4 });
});

Deno.test("yaw convention: yaw 0 faces -Z, positive yaw turns toward -X", () => {
  const forward = { x: 0, y: 0, z: -1 };
  const facing = vec3.applyQuat(vec3.create(), forward, quat.fromYaw(quat.identity(), Math.PI / 2));
  assertAlmostEquals(facing.x, -1, 1e-12);
  assertAlmostEquals(facing.z, 0, 1e-12);
  for (const yaw of [0, 0.3, -1.2, 2.9]) {
    assertAlmostEquals(quat.yawOf(quat.fromYaw(quat.identity(), yaw)), yaw, 1e-12);
  }
});

Deno.test("quat multiply composes rotations (b first, then a) and fromEulerDeg matches yaw", () => {
  const a = quat.fromYaw(quat.identity(), 0.4);
  const b = quat.fromYaw(quat.identity(), 0.6);
  assertAlmostEquals(quat.yawOf(quat.multiply(quat.identity(), a, b)), 1.0, 1e-12);
  const yaw90 = quat.fromEulerDeg(quat.identity(), 0, 90, 0);
  assertAlmostEquals(quat.yawOf(yaw90), Math.PI / 2, 1e-12);
  // X then Z: rotating +Y by 90 deg about Z (applied first) gives -X; XYZ order applies Z first.
  const q = quat.fromEulerDeg(quat.identity(), 90, 0, 90);
  const v = vec3.applyQuat(vec3.create(), { x: 0, y: 1, z: 0 }, q);
  assert(vec3.equals(v, { x: -1, y: 0, z: 0 }, 1e-12), JSON.stringify(v));
});

Deno.test("quat slerp interpolates along the shorter arc and stays unit length", () => {
  const a = quat.fromYaw(quat.identity(), 0);
  const b = quat.fromYaw(quat.identity(), 1);
  assertAlmostEquals(quat.yawOf(quat.slerp(quat.identity(), a, b, 0.25)), 0.25, 1e-12);
  // -b is the same rotation as b; slerp still goes the short way.
  const negB = { x: -b.x, y: -b.y, z: -b.z, w: -b.w };
  assertAlmostEquals(quat.yawOf(quat.slerp(quat.identity(), a, negB, 0.5)), 0.5, 1e-12);
  const near = quat.slerp(quat.identity(), a, quat.fromYaw(quat.identity(), 1e-6), 0.5);
  assertAlmostEquals(Math.hypot(near.x, near.y, near.z, near.w), 1, 1e-12);
  assertEquals(quat.setIdentity({ x: 1, y: 2, z: 3, w: 4 }), { x: 0, y: 0, z: 0, w: 1 });
});
