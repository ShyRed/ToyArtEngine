import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  clampScaleY,
  effectiveScale,
  feelStrength,
  landingIntensity,
  smoothstep,
  volumeKeepingXZ,
} from "./feel_amounts.ts";

const EPS = 1e-12;

Deno.test("strength is exaggeration x motionScale; reduceMotion's 0.5 halves it", () => {
  assertEquals(feelStrength(0.6, 1), 0.6);
  assertEquals(feelStrength(1, 1), 1);
  assertEquals(feelStrength(1, 0.5), 0.5);
  assertEquals(feelStrength(0.6, 0.5), 0.3);
});

Deno.test("a scale factor s becomes 1 + (s - 1) x E x amount", () => {
  assertAlmostEquals(effectiveScale(0.7, 0.6), 0.82, EPS);
  assertAlmostEquals(effectiveScale(1.08, 0.6), 1.048, EPS);
  assertAlmostEquals(effectiveScale(0.7, 1), 0.7, EPS);
  assertAlmostEquals(effectiveScale(0.7, 1, 0.5), 0.85, EPS);
  assertAlmostEquals(effectiveScale(0.7, 0.5), 0.85, EPS);
  assertEquals(effectiveScale(1.3, 0), 1);
});

Deno.test("the Y clamp keeps scales inside squashClamp", () => {
  assertEquals(clampScaleY(0.7, 0.8, 1.2), 0.8);
  assertEquals(clampScaleY(1.3, 0.8, 1.2), 1.2);
  assertEquals(clampScaleY(1.05, 0.8, 1.2), 1.05);
  assertEquals(clampScaleY(0.5, 0.6, 1.4), 0.6);
});

Deno.test("volume-keeping X/Z scale is 1/√y", () => {
  assertAlmostEquals(volumeKeepingXZ(0.25), 2, EPS);
  assertAlmostEquals(volumeKeepingXZ(1), 1, EPS);
  assertEquals(volumeKeepingXZ(0), 1);
});

Deno.test("landing intensity = clamp((speed - minSpeed) / (fullSpeed - minSpeed), 0, 1)", () => {
  assertEquals(landingIntensity(0.5, 1, 8), 0);
  assertEquals(landingIntensity(1, 1, 8), 0);
  assertAlmostEquals(landingIntensity(4.5, 1, 8), 0.5, EPS);
  assertEquals(landingIntensity(8, 1, 8), 1);
  assertEquals(landingIntensity(20, 1, 8), 1);
});

Deno.test("smoothstep ramps from edge0 to edge1", () => {
  assertEquals(smoothstep(0.1, 0.4, 0.05), 0);
  assertEquals(smoothstep(0.1, 0.4, 0.4), 1);
  assertAlmostEquals(smoothstep(0.1, 0.4, 0.25), 0.5, EPS);
});
