/**
 * Screen projection for world-anchored UI (UI-07, M05 contract §7.1): origin-relative points and
 * absolute World Positions project through the camera of the last drawn Frame into CSS px; a World
 * Position subtracts the Floating Origin the Frame was drawn with; points behind the camera and
 * snapshots without a drawn Frame report false; depth runs 0..1 from near to far; no allocation.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertFalse } from "@std/assert";
import { ProjectionSnapshot } from "./projection.ts";

/** A column-major perspective projection (three.js `makePerspective` layout). */
function perspective(fovDeg: number, aspect: number, near: number, far: number): Float64Array {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  const m = new Float64Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = -(far + near) / (far - near);
  m[11] = -1;
  m[14] = (-2 * far * near) / (far - near);
  return m;
}

/** A view matrix (world to camera) for a camera at `z` looking down -Z. */
function viewAt(z: number): Float64Array {
  const m = new Float64Array(16);
  for (const index of [0, 5, 10, 15]) m[index] = 1;
  m[14] = -z;
  return m;
}

function snapshot(origin = { x: 0, y: 0, z: 0 }): ProjectionSnapshot {
  const projection = new ProjectionSnapshot();
  projection.capture(perspective(90, 2, 1, 101), viewAt(10), 1, 101, origin, 800, 400);
  return projection;
}

Deno.test("nothing drawn yet: every projection reports false", () => {
  const out = { x: -1, y: -1, depth: -1 };
  assertFalse(new ProjectionSnapshot().projectRelative(0, 0, 0, out));
  assertEquals(out, { x: -1, y: -1, depth: -1 });
});

Deno.test("a point on the view axis lands in the center; up is up and right is right in CSS px", () => {
  const projection = snapshot();
  const out = { x: 0, y: 0, depth: 0 };
  assert(projection.projectRelative(0, 0, 0, out));
  assertAlmostEquals(out.x, 400);
  assertAlmostEquals(out.y, 200);
  assert(projection.projectRelative(1, 1, 0, out)); // 10 m away, fov 90: 1 m is 1/10 of the half-height
  assertAlmostEquals(out.x, 400 + 0.1 * 400 / 2);
  assertAlmostEquals(out.y, 200 - 0.1 * 200);
});

Deno.test("depth is 0 at the near plane and 1 at the far plane", () => {
  const projection = snapshot();
  const out = { x: 0, y: 0, depth: 0 };
  assert(projection.projectRelative(0, 0, 9, out)); // 1 m in front of the camera
  assertAlmostEquals(out.depth, 0);
  assert(projection.projectRelative(0, 0, -91, out)); // 101 m in front
  assertAlmostEquals(out.depth, 1);
  assert(projection.projectRelative(0, 0, -40, out));
  assertAlmostEquals(out.depth, 0.49);
});

Deno.test("behind the camera or on its plane reports false", () => {
  const projection = snapshot();
  const out = { x: 0, y: 0, depth: 0 };
  assertFalse(projection.projectRelative(0, 0, 11, out));
  assertFalse(projection.projectRelative(0, 0, 10, out));
});

Deno.test("a World Position subtracts the Floating Origin of the drawn Frame", () => {
  const origin = { x: 10_000, y: 0, z: -20_000 };
  const projection = snapshot(origin);
  const relative = { x: 0, y: 0, depth: 0 };
  const world = { x: 0, y: 0, depth: 0 };
  assert(projection.projectRelative(1, 1, 0, relative));
  assert(projection.projectWorld({ x: 10_001, y: 1, z: -20_000 }, world));
  assertEquals(world, relative);
  origin.x = 0; // the snapshot keeps its own copy of the origin
  assert(projection.projectWorld({ x: 10_001, y: 1, z: -20_000 }, world));
  assertEquals(world, relative);
});
