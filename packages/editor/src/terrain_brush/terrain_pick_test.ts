/**
 * The Terrain brush's picking (M13 §16.1): a screen ray meets the terrain at the right point on
 * flat and sloped ground, skips stretches without terrain, and the brush circle follows the
 * terrain's height.
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { brushCircle, terrainUnderRay } from "./terrain_pick.ts";

Deno.test("a ray meets flat terrain where its height equals the terrain's", () => {
  const hit = terrainUnderRay(
    { origin: { x: 0, y: 50, z: 0 }, direction: { x: 1, y: -1, z: 0 } },
    () => 5,
  );
  assertAlmostEquals(hit!.x, 45, 1e-3);
  assertEquals(hit!.y, 5);
  assertAlmostEquals(hit!.z, 0, 1e-9);
});

Deno.test("a ray meets sloped terrain and the point lies on it", () => {
  const height = (x: number) => x * 0.5;
  const hit = terrainUnderRay(
    { origin: { x: 0, y: 30, z: 10 }, direction: { x: 2, y: -1, z: 0 } },
    height,
  );
  // 30 - t/√5 = (2t/√5)/2 → x = 30
  assertAlmostEquals(hit!.x, 30, 1e-3);
  assertAlmostEquals(hit!.y, height(hit!.x), 1e-9);
});

Deno.test("stretches without terrain are skipped and a miss is null", () => {
  const island = (x: number) => (x >= 100 ? 0 : null);
  const hit = terrainUnderRay(
    { origin: { x: 0, y: 10, z: 0 }, direction: { x: 1, y: -0.05, z: 0 } },
    island,
  );
  assertAlmostEquals(hit!.x, 200, 1e-2);
  assertEquals(
    terrainUnderRay({ origin: { x: 0, y: 10, z: 0 }, direction: { x: 0, y: 1, z: 0 } }, () => 0),
    null,
  );
  assertEquals(
    terrainUnderRay({ origin: { x: 0, y: 10, z: 0 }, direction: { x: 0, y: 0, z: 0 } }, () => 0),
    null,
  );
});

Deno.test("the brush circle lies at the radius on the terrain's height", () => {
  const points = brushCircle({ x: 10, y: 2, z: -4 }, 3, (x) => (x > 10 ? 7 : null), 8);
  assertEquals(points.length, 8);
  for (const point of points) {
    assertAlmostEquals(Math.hypot(point.x - 10, point.z + 4), 3, 1e-9);
  }
  assertEquals(points[0].y, 7); // angle 0 → x = 13, terrain there
  assertEquals(points[4].y, 2); // angle π → x = 7, no terrain: the centre's height
});
