/**
 * Shadow mode selection and bias defaults (M21 contract §8.1).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { QUALITY_LEVELS, qualitySettings } from "../quality.ts";
import {
  CASCADE_SPLIT_LAMBDA,
  cascadeSplits,
  pcssLightSizeTexels,
  sameShadowMode,
  SHADOW_FAR_M,
  shadowMode,
  shadowNormalBias,
  shadowRigOf,
} from "./shadow_mode.ts";

Deno.test("shadowMode: low has no map on any rig", () => {
  for (const rig of ["threeQuarter", "follow", "free", "openWorld"] as const) {
    assertEquals(shadowMode(qualitySettings("low"), rig, "webgpu"), {
      maps: 0,
      filter: "pcf",
      size: 0,
    });
  }
});

Deno.test("shadowMode: follow, orbit, free and Open Worlds get 2 cascades on medium and up", () => {
  for (const level of ["medium", "high", "ultra"] as const) {
    for (const rig of ["follow", "orbit", "free", "openWorld"] as const) {
      for (const backend of ["webgpu", "webgl2"] as const) {
        assertEquals(shadowMode(qualitySettings(level), rig, backend).maps, 2, `${level} ${rig}`);
      }
    }
  }
});

Deno.test("shadowMode: three-quarter and side-scroller rigs keep one fitted map", () => {
  for (const level of ["medium", "high", "ultra"] as const) {
    for (const rig of ["threeQuarter", "sideScroller"] as const) {
      const mode = shadowMode(qualitySettings(level), rig, "webgpu");
      assertEquals(mode.maps, 1, `${level} ${rig}`);
      assertEquals(mode.size, qualitySettings(level).shadowMapSize);
    }
  }
});

Deno.test("shadowMode: PCSS at ultra only, PCF elsewhere", () => {
  const filters = QUALITY_LEVELS.map((level) =>
    shadowMode(qualitySettings(level), "follow", "webgpu").filter
  );
  assertEquals(filters, ["pcf", "pcf", "pcf", "pcss"]);
});

Deno.test("shadowMode: a Quality Preset without cascades uses one map on every rig", () => {
  const settings = { shadowMapSize: 1024, shadowCascades: 0, shadowFilter: "pcf" } as const;
  assertEquals(shadowMode(settings, "follow", "webgl2").maps, 1);
});

Deno.test("shadowRigOf: any rig of an Open World is openWorld", () => {
  assertEquals(shadowRigOf("threeQuarter", true), "openWorld");
  assertEquals(shadowRigOf("threeQuarter", false), "threeQuarter");
});

Deno.test("sameShadowMode compares maps, filter and size", () => {
  const a = shadowMode(qualitySettings("high"), "follow", "webgpu");
  assert(sameShadowMode(a, shadowMode(qualitySettings("high"), "free", "webgpu")));
  assert(!sameShadowMode(a, shadowMode(qualitySettings("high"), "threeQuarter", "webgpu")));
  assert(!sameShadowMode(a, shadowMode(qualitySettings("ultra"), "follow", "webgpu")));
});

Deno.test("cascadeSplits: practical split at lambda 0.6, the last split is the far end", () => {
  const splits = cascadeSplits(2, 0.5, SHADOW_FAR_M, []);
  assertEquals(splits.length, 2);
  assertEquals(splits[1], 1);
  const uniform = (0.5 + (SHADOW_FAR_M - 0.5) / 2) / SHADOW_FAR_M;
  const logarithmic = Math.sqrt(0.5 * SHADOW_FAR_M) / SHADOW_FAR_M;
  assertAlmostEquals(splits[0], uniform + (logarithmic - uniform) * CASCADE_SPLIT_LAMBDA, 1e-12);
  assert(splits[0] < uniform, "the near cascade is shorter than a uniform split");
});

Deno.test("shadowNormalBias: 0.6 texel world sizes; pcssLightSizeTexels: half the softness", () => {
  assertAlmostEquals(shadowNormalBias(40, 2048), (0.6 * 40) / 2048, 1e-12);
  assertEquals(shadowNormalBias(40, 0), 0);
  assertEquals(pcssLightSizeTexels(3), 1.5);
  assertEquals(pcssLightSizeTexels(-1), 0);
});
