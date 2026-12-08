import { assertAlmostEquals, assertEquals } from "@std/assert";
import { createGodRaySun, godRaySun } from "./god_rays_sun.ts";

/** A camera at the origin looking down −z (identity view), 90° vertical FOV, square aspect. */
const VIEW = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const f = 1 / Math.tan(Math.PI / 4);
const PERSPECTIVE = [f, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.2, 0];
const ORTHO = [0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, -0.01, 0, 0, 0, -1, 1];

function unit(x: number, y: number, z: number) {
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
}

Deno.test("a light straight ahead sits at the screen centre, fully in view", () => {
  const sun = godRaySun(VIEW, PERSPECTIVE, unit(0, 0, -1), createGodRaySun());
  assertAlmostEquals(sun.x, 0.5, 1e-9);
  assertAlmostEquals(sun.y, 0.5, 1e-9);
  assertEquals(sun.inView, 1);
});

Deno.test("up and right map to the top right (screenUV y = 0 at the top)", () => {
  const sun = godRaySun(VIEW, PERSPECTIVE, unit(0.5, 0.5, -1), createGodRaySun());
  assertAlmostEquals(sun.x, 0.75, 1e-9);
  assertAlmostEquals(sun.y, 0.25, 1e-9);
  assertEquals(sun.inView, 1);
});

Deno.test("outside the screen the rays fade out by half a screen; behind the camera they are 0", () => {
  const edge = godRaySun(VIEW, PERSPECTIVE, unit(1.5, 0, -1), createGodRaySun()); // uv.x 1.25
  assertAlmostEquals(edge.x, 1.25, 1e-9);
  assertAlmostEquals(edge.inView, 0.5, 1e-9);
  assertEquals(godRaySun(VIEW, PERSPECTIVE, unit(3, 0, -1), createGodRaySun()).inView, 0);
  assertEquals(godRaySun(VIEW, PERSPECTIVE, unit(0, 0.3, 1), createGodRaySun()).inView, 0);
});

Deno.test("an orthographic camera has no vanishing point: no rays", () => {
  assertEquals(godRaySun(VIEW, ORTHO, unit(0, 0, -1), createGodRaySun()).inView, 0);
});
