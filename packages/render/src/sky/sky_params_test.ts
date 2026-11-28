import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { srgbToLinear, styleChannel } from "@toyart/style";
import { styleVectorOf } from "../post/style_vector_fixture.ts";
import { createLinearRgb } from "../post/style_vector_reads.ts";
import {
  createSkyParams,
  screenGradient,
  screenGradientZenithWeight,
  skyParamsFromVector,
  sunDirection,
  sunDisc,
  worldGradient,
} from "./sky_params.ts";

Deno.test("screen gradient: zenith at the top (screenUV.y = 0), horizon at the bottom", () => {
  assertEquals(screenGradientZenithWeight(0), 1);
  assertEquals(screenGradientZenithWeight(1), 0);
  const params = skyParamsFromVector(styleVectorOf("storybook"), 0, createSkyParams());
  const top = screenGradient(params, 0, createLinearRgb());
  const bottom = screenGradient(params, 1, createLinearRgb());
  assertAlmostEquals(top.b, params.zenith.b, 1e-12);
  assertAlmostEquals(bottom.r, params.horizon.r, 1e-12);
});

Deno.test("skyParamsFromVector: Storybook uses the screen-space gradient, Diorama the world one", () => {
  assertEquals(
    skyParamsFromVector(styleVectorOf("storybook"), 0, createSkyParams()).screenSpace,
    1,
  );
  assertEquals(skyParamsFromVector(styleVectorOf("diorama"), 0, createSkyParams()).screenSpace, 0);
});

Deno.test("skyParamsFromVector: horizon is the palette horizon in linear sRGB", () => {
  const params = skyParamsFromVector(styleVectorOf("diorama"), 0, createSkyParams());
  // Diorama horizon #DCEAF8.
  assertAlmostEquals(params.horizon.r, srgbToLinear(0xdc / 255), 1e-4);
  assertAlmostEquals(params.horizon.b, srgbToLinear(0xf8 / 255), 1e-4);
});

Deno.test("sun: a disabled sun contributes nothing; direction from its own azimuth/elevation", () => {
  const vector = styleVectorOf("diorama");
  const off = skyParamsFromVector(vector, 0, createSkyParams());
  assertEquals([off.sunColor.r, off.sunColor.g, off.sunColor.b], [0, 0, 0]);
  vector[styleChannel("sky.sun.enabled")] = 1;
  vector[styleChannel("sky.sun.intensity")] = 2;
  vector[styleChannel("sky.sun.azimuthDeg")] = 180;
  vector[styleChannel("sky.sun.elevationDeg")] = 30;
  const on = skyParamsFromVector(vector, 0, createSkyParams());
  assert(on.sunColor.r > 1);
  // Azimuth 180° at camera yaw 0: straight ahead of the camera (it looks toward -Z), 30° up.
  assertAlmostEquals(on.sunDirection.z, -Math.cos(Math.PI / 6), 1e-9);
  assertAlmostEquals(on.sunDirection.y, 0.5, 1e-9);
  assertAlmostEquals(on.sunDirection.x, 0, 1e-9);
  assertEquals(sunDisc(on, on.sunDirection), 1);
  assertEquals(sunDisc(on, { x: 0, y: 1, z: 0 }), 0);
});

Deno.test("sunDirection: relative to the camera yaw", () => {
  const out = { x: 0, y: 0, z: 0 };
  // Camera yaw 90° looks toward -X; azimuth 180° (ahead) puts the sun at -X.
  sunDirection(out, 180, 0, 90);
  assertAlmostEquals(out.x, -1, 1e-9);
  assertAlmostEquals(out.z, 0, 1e-9);
});

Deno.test("worldGradient: ground below the horizon, zenith above", () => {
  const params = skyParamsFromVector(styleVectorOf("diorama"), 0, createSkyParams());
  const up = worldGradient(params, 1, createLinearRgb());
  const down = worldGradient(params, -1, createLinearRgb());
  const level = worldGradient(params, 0, createLinearRgb());
  assertAlmostEquals(up.b, params.zenith.b, 1e-12);
  assertAlmostEquals(down.g, params.ground.g, 1e-12);
  assertAlmostEquals(level.r, params.horizon.r, 1e-12);
});
