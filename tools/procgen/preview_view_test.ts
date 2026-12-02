/** Preview cameras, placement and framing (M11 §14.1). */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import {
  ExtentBuilder,
  FRAME_MARGIN,
  frameExtent,
  ORIGIN_PLACEMENT,
  placePoint,
  previewCamera,
} from "./preview_view.ts";

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

Deno.test("both cameras have orthonormal axes", () => {
  for (const kind of ["three-quarter", "top"] as const) {
    const { right, up, forward } = previewCamera(kind);
    for (const axis of [right, up, forward]) assertAlmostEquals(dot(axis, axis), 1, 1e-12);
    assertAlmostEquals(dot(right, up), 0, 1e-12);
    assertAlmostEquals(dot(right, forward), 0, 1e-12);
    assertAlmostEquals(dot(up, forward), 0, 1e-12);
  }
});

Deno.test("the 3/4 view looks down 30° from yaw 45°; the top view looks straight down, north up", () => {
  const quarter = previewCamera("three-quarter");
  assertEquals(quarter.yawDeg, 45);
  assertAlmostEquals(quarter.forward.y, -0.5, 1e-12);
  assert(quarter.forward.x < 0 && quarter.forward.z < 0, "looks toward -X -Z");
  assert(quarter.up.y > 0, "world up is screen up");
  const top = previewCamera("top");
  assertAlmostEquals(top.forward.y, -1, 1e-12);
  assertAlmostEquals(top.up.z, -1, 1e-12);
  assertAlmostEquals(top.right.x, 1, 1e-12);
});

Deno.test("placePoint rotates about +Y, scales and moves", () => {
  const out = { x: 0, y: 0, z: 0 };
  placePoint(out, { x: 1, y: 2, z: 3, yaw: Math.PI / 2, scale: 2 }, 1, 1, 0);
  assertAlmostEquals(out.x, 1, 1e-12);
  assertAlmostEquals(out.y, 4, 1e-12);
  assertAlmostEquals(out.z, 1, 1e-12);
  placePoint(out, ORIGIN_PLACEMENT, 0.5, 0.25, -1);
  assertEquals(out, { x: 0.5, y: 0.25, z: -1 });
});

Deno.test("framing fits the larger screen extent into the cell minus the margin", () => {
  const extents = new ExtentBuilder(previewCamera("top"));
  extents.addBounds({ min: { x: -2, y: 0, z: -1 }, max: { x: 2, y: 1, z: 1 } }, ORIGIN_PLACEMENT);
  const extent = extents.build();
  assertAlmostEquals(extent.maxRight - extent.minRight, 4, 1e-12);
  const frame = frameExtent(extent, 100);
  assertAlmostEquals(frame.scale, (100 * (1 - 2 * FRAME_MARGIN)) / 4, 1e-12);
  assertAlmostEquals(frame.centerRight, 0, 1e-12);
});

Deno.test("an empty scene frames a 1 m square", () => {
  const extent = new ExtentBuilder(previewCamera("three-quarter")).build();
  assertEquals(extent.maxRight - extent.minRight, 1);
});
