import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { styleChannel } from "@toyart/style";
import { styleVectorOf } from "../post/style_vector_fixture.ts";
import { screenSkyHazeWeight, SKY_HAZE_BAND, skyHazeWeight } from "./sky_haze.ts";
import { createSkyParams, skyParamsFromVector } from "./sky_params.ts";

Deno.test("sky haze: skyAmount at the horizon, fading out by the band above and below", () => {
  assertEquals(skyHazeWeight(0, 0.6), 0.6);
  assertAlmostEquals(skyHazeWeight(SKY_HAZE_BAND / 2, 1), 0.5, 1e-12);
  assertAlmostEquals(skyHazeWeight(-SKY_HAZE_BAND / 2, 1), 0.5, 1e-12);
  assertEquals(skyHazeWeight(SKY_HAZE_BAND, 1), 0);
  assertEquals(skyHazeWeight(0.9, 1), 0);
  assertEquals(skyHazeWeight(0, 0), 0, "skyAmount 0 is the M20 sky");
  assertEquals(skyHazeWeight(0, 3), 1, "clamped");
});

Deno.test("screen-space sky haze sits at the bottom of the screen", () => {
  assertEquals(screenSkyHazeWeight(1, 0.5), 0.5);
  assertEquals(screenSkyHazeWeight(0, 0.5), 0);
  assert(screenSkyHazeWeight(0.7, 1) > screenSkyHazeWeight(0.4, 1));
});

Deno.test("sky params carry the fog colour and skyAmount of the Style Vector", () => {
  const vector = styleVectorOf("diorama").slice();
  vector[styleChannel("fog.skyAmount")] = 0.4;
  const params = skyParamsFromVector(vector, 0, createSkyParams());
  assertEquals(params.skyAmount, 0.4);
  assert(params.fogColor.r > 0 && params.fogColor.b > 0);
});
