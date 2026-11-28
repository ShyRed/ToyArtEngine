import { assertAlmostEquals, assertEquals } from "@std/assert";
import { quat } from "./quat.ts";
import { vec3 } from "./vec3.ts";

Deno.test("quat.conjugate inverts a unit quaternion", () => {
  const q = quat.fromEulerDeg(quat.identity(), 20, 35, -50);
  const product = quat.multiply(quat.identity(), q, quat.conjugate(quat.identity(), q));
  assertAlmostEquals(product.x, 0, 1e-12);
  assertAlmostEquals(product.y, 0, 1e-12);
  assertAlmostEquals(product.z, 0, 1e-12);
  assertAlmostEquals(product.w, 1, 1e-12);
});

Deno.test("quat.conjugate may write into its input", () => {
  const q = { x: 0.1, y: 0.2, z: 0.3, w: 0.927 };
  assertEquals(quat.conjugate(q, q), { x: -0.1, y: -0.2, z: -0.3, w: 0.927 });
});

Deno.test("quat.normalize scales to unit length and maps zero to identity", () => {
  const q = quat.normalize(quat.identity(), { x: 0, y: 2, z: 0, w: 2 });
  assertAlmostEquals(q.y, Math.SQRT1_2, 1e-12);
  assertAlmostEquals(q.w, Math.SQRT1_2, 1e-12);
  assertEquals(quat.normalize(quat.identity(), { x: 0, y: 0, z: 0, w: 0 }), quat.identity());
  assertEquals(
    quat.normalize(quat.identity(), { x: Number.NaN, y: 0, z: 0, w: 1 }),
    quat.identity(),
  );
});

Deno.test("quat.fromAxisAngle about +Y equals fromYaw", () => {
  const a = quat.fromAxisAngle(quat.identity(), { x: 0, y: 1, z: 0 }, 0.7);
  const b = quat.fromYaw(quat.identity(), 0.7);
  assertAlmostEquals(a.x, b.x, 1e-15);
  assertAlmostEquals(a.y, b.y, 1e-15);
  assertAlmostEquals(a.z, b.z, 1e-15);
  assertAlmostEquals(a.w, b.w, 1e-15);
});

Deno.test("quat.fromAxisAngle rotates +Y by 90 degrees about +X to +Z", () => {
  const q = quat.fromAxisAngle(quat.identity(), { x: 1, y: 0, z: 0 }, Math.PI / 2);
  const rotated = vec3.applyQuat(vec3.create(), { x: 0, y: 1, z: 0 }, q);
  assertAlmostEquals(rotated.x, 0, 1e-12);
  assertAlmostEquals(rotated.y, 0, 1e-12);
  assertAlmostEquals(rotated.z, 1, 1e-12);
});
