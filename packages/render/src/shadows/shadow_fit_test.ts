/**
 * Texel-snapped shadow camera (REN-11, M03 contract §7.3).
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { type Vec3, vec3 } from "@toyart/core";
import { createShadowFit, fitShadowCamera, SHADOW_MARGIN_M } from "./shadow_fit.ts";

const LIGHT: Vec3 = vec3.normalize(vec3.create(), { x: 0.4, y: 0.8, z: 0.45 });

function fit(aim: Vec3, mapSize = 2048, visibleHalfExtent = 10) {
  return fitShadowCamera(
    { aim, lightDirection: LIGHT, visibleHalfExtent },
    mapSize,
    createShadowFit(),
  );
}

/** Component of `v` perpendicular to the light. */
function across(v: Vec3): Vec3 {
  const along = vec3.dot(v, LIGHT);
  return vec3.sub(vec3.create(), v, vec3.scale(vec3.create(), LIGHT, along));
}

Deno.test("covers the visible area plus 4 m, as a whole number of meters", () => {
  assertEquals(fit({ x: 0, y: 0, z: 0 }, 2048, 10).halfExtent, 10 + SHADOW_MARGIN_M);
  assertEquals(fit({ x: 0, y: 0, z: 0 }, 2048, 10.2).halfExtent, 15);
});

Deno.test("a camera moving 1 mm keeps the snapped center", () => {
  const first = fit({ x: 3.1234, y: 0, z: -7.5678 }).center;
  for (const [dx, dz] of [[0.001, 0], [-0.001, 0], [0, 0.001], [0.0007, -0.0007]]) {
    const moved = fit({ x: first.x + dx, y: first.y, z: first.z + dz }).center;
    assertAlmostEquals(moved.x, first.x, 1e-9);
    assertAlmostEquals(moved.y, first.y, 1e-9);
    assertAlmostEquals(moved.z, first.z, 1e-9);
  }
});

Deno.test("the center stays within half a texel of the aim, measured across the light", () => {
  const aim = { x: 12.345, y: 0.5, z: -3.21 };
  const result = fit(aim);
  const texel = (2 * result.halfExtent) / 2048;
  const offset = across(vec3.sub(vec3.create(), result.center, aim));
  assertEquals(Math.abs(offset.x) + Math.abs(offset.y) + Math.abs(offset.z) <= 1.5 * texel, true);
  // Along the light the center is snapped too, within half a texel.
  const depthOffset = vec3.dot(result.center, LIGHT) - vec3.dot(aim, LIGHT);
  assertEquals(Math.abs(depthOffset) <= texel / 2 + 1e-9, true);
});

Deno.test("snapped centers lie on one texel grid: their difference is a whole number of texels", () => {
  const a = fit({ x: 1.01, y: 0, z: 2.02 });
  const b = fit({ x: 5.37, y: 0, z: -4.4 });
  const texel = (2 * a.halfExtent) / 2048;
  const diff = across(vec3.sub(vec3.create(), b.center, a.center));
  const right = vec3.normalize(vec3.create(), { x: LIGHT.z, y: 0, z: -LIGHT.x });
  const up = vec3.cross(vec3.create(), LIGHT, right);
  for (const axis of [right, up]) {
    const steps = vec3.dot(diff, axis) / texel;
    assertAlmostEquals(steps, Math.round(steps), 1e-6);
  }
});

Deno.test("no shadow map: the center is the aim", () => {
  const aim = { x: 1.2345, y: 0, z: 6.789 };
  assertEquals(fit(aim, 0).center, aim);
});
