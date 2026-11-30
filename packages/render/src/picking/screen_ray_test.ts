/**
 * `renderer.screenRay` math (M08 §6.1): rays through canvas points of perspective and orthographic
 * views start on the near plane, point into the view and are absolute (Floating Origin added).
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { MutableRay } from "../renderer.ts";
import { ProjectionSnapshot } from "../projection.ts";
import { invertMatrix4, screenRayFrom } from "./screen_ray.ts";
import { HEIGHT, snapshotOf, viewAt, WIDTH } from "./test_support.ts";

function ray(): MutableRay {
  return { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
}

Deno.test("invertMatrix4 inverts and reports singular matrices", () => {
  const m = [2, 0, 0, 0, 0, 4, 0, 0, 0, 0, 8, 0, 1, 2, 3, 1];
  const out = new Float64Array(16);
  assert(invertMatrix4(m, out));
  assertAlmostEquals(out[0], 0.5);
  assertAlmostEquals(out[12], -0.5);
  assertEquals(invertMatrix4(new Float64Array(16), out), false);
});

Deno.test("no ray before the first Frame", () => {
  assertEquals(screenRayFrom(new ProjectionSnapshot(), 10, 10, ray()), false);
});

Deno.test("perspective: the centre ray looks down the view axis from the near plane", () => {
  const snapshot = snapshotOf(viewAt({ x: 1, y: 2, z: 10 }));
  const out = ray();
  assert(screenRayFrom(snapshot, WIDTH / 2, HEIGHT / 2, out));
  assertAlmostEquals(out.direction.x, 0, 1e-9);
  assertAlmostEquals(out.direction.y, 0, 1e-9);
  assertAlmostEquals(out.direction.z, -1, 1e-9);
  assertAlmostEquals(out.origin.x, 1, 1e-6);
  assertAlmostEquals(out.origin.y, 2, 1e-6);
  assertAlmostEquals(out.origin.z, 10 - 0.1, 1e-6);
});

Deno.test("perspective: an edge ray leans by half the field of view", () => {
  const snapshot = snapshotOf(viewAt({ x: 0, y: 0, z: 0 }, { fovDeg: 60 }));
  const out = ray();
  assert(screenRayFrom(snapshot, WIDTH / 2, 0, out));
  const angle = Math.atan2(out.direction.y, -out.direction.z) * 180 / Math.PI;
  assertAlmostEquals(angle, 30, 1e-6);
});

Deno.test("orthographic: rays are parallel and start across the view", () => {
  const view = viewAt({ x: 0, y: 5, z: 0 }, {
    projection: "orthographic",
    pitchDeg: 90,
    orthoHeight: 10,
  });
  const snapshot = snapshotOf(view);
  const a = ray();
  const b = ray();
  assert(screenRayFrom(snapshot, WIDTH / 2, HEIGHT / 2, a));
  assert(screenRayFrom(snapshot, WIDTH, HEIGHT / 2, b));
  for (const r of [a, b]) {
    assertAlmostEquals(r.direction.y, -1, 1e-9, "looking straight down");
    assertAlmostEquals(r.origin.y, 5 - 0.1, 1e-6, "from the near plane");
  }
  // The right edge is half the visible width (10 m × 2 aspect / 2) away from the centre.
  assertAlmostEquals(Math.hypot(b.origin.x - a.origin.x, b.origin.z - a.origin.z), 10, 1e-6);
});

Deno.test("the Floating Origin is added back to the ray origin", () => {
  const origin = { x: 1000, y: 0, z: -500 };
  const snapshot = snapshotOf(viewAt({ x: 1000, y: 3, z: -490 }), origin);
  const out = ray();
  assert(screenRayFrom(snapshot, WIDTH / 2, HEIGHT / 2, out));
  assertAlmostEquals(out.origin.x, 1000, 1e-6);
  assertAlmostEquals(out.origin.z, -490.1, 1e-6);
});
