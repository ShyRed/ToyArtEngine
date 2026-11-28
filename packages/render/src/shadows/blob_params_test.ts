/**
 * Blob shadow math (REN-11, M03 contract §7.4).
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  blobAlphaCap,
  blobFalloff,
  blobOpacity,
  blobRadius,
  blobShadowEnabled,
} from "./blob_params.ts";

Deno.test("radius = radiusScale × footprint width, growing 10 % per meter of height", () => {
  assertAlmostEquals(blobRadius(0.6, 0.8, 0.5, 0), 0.48, 1e-12);
  assertAlmostEquals(blobRadius(0.6, 0.5, 1.2, 0), 0.72, 1e-12);
  assertAlmostEquals(blobRadius(0.6, 1, 1, 2), 0.72, 1e-12);
  assertAlmostEquals(blobRadius(0.6, 1, 1, -1), 0.6, 1e-12, "below ground counts as 0");
});

Deno.test("opacity fades with height and is gone at 3 m", () => {
  assertEquals(blobOpacity(0.35, 0), 0.35);
  const half = blobOpacity(0.35, 1.5);
  assertAlmostEquals(half, 0.175, 1e-12);
  assertEquals(blobOpacity(0.35, 3), 0);
  assertEquals(blobOpacity(0.35, 10), 0);
});

Deno.test("radial falloff: full inside 0.1, none at the rim", () => {
  assertEquals(blobFalloff(0), 1);
  assertEquals(blobFalloff(0.1), 1);
  assertEquals(blobFalloff(0.5), 0);
  assertEquals(blobFalloff(0.3) > 0 && blobFalloff(0.3) < 1, true);
});

Deno.test("low clamps the alpha to 1 − minBrightness, so the lit floor holds for any ink", () => {
  const cap = blobAlphaCap(false, 0.58);
  assertAlmostEquals(cap, 0.42, 1e-12);
  // Worst case: black ink at full alpha over a lit surface keeps 1 − cap = minBrightness of it.
  assertAlmostEquals(1 - cap, 0.58, 1e-12);
  assertEquals(blobAlphaCap(true, 0.58), 1);
});

Deno.test("auto = on for every role except environment", () => {
  assertEquals(blobShadowEnabled("environment", "auto"), false);
  assertEquals(blobShadowEnabled("player", "auto"), true);
  assertEquals(blobShadowEnabled("collectible", "auto"), true);
  assertEquals(blobShadowEnabled("environment", "on"), true);
  assertEquals(blobShadowEnabled("player", "off"), false);
});
