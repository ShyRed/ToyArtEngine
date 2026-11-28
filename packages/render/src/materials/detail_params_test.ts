/**
 * Detail recipe parameters (PROC-12): versions, amplitudes (art-style checklist item 8) and the
 * scale and seed mapping.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { DETAIL_RECIPES, FAMILY_DETAIL_RECIPE, MATERIAL_FAMILIES } from "@toyart/style";
import {
  DETAIL_AMPLITUDES,
  DETAIL_RECIPE_VERSIONS,
  detailAlbedoAmplitude,
  detailFrequency,
  detailSeedOffset,
} from "./detail_params.ts";

Deno.test("every recipe has version 1 in M03", () => {
  assertEquals(Object.keys(DETAIL_RECIPE_VERSIONS).sort(), [...DETAIL_RECIPES].sort());
  for (const recipe of DETAIL_RECIPES) assertEquals(DETAIL_RECIPE_VERSIONS[recipe], 1, recipe);
});

Deno.test("recipe albedo amplitude stays within 0.06 L at strength 1 (checklist item 8)", () => {
  for (const recipe of DETAIL_RECIPES) {
    const amplitude = detailAlbedoAmplitude(recipe, 1);
    assertEquals(amplitude <= 0.06, true, `${recipe}: ${amplitude}`);
  }
  assertEquals(detailAlbedoAmplitude("none", 1), 0);
});

Deno.test("amplitudes follow the §6.4 table", () => {
  assertEquals(DETAIL_AMPLITUDES.speckle.albedoL, 0.03);
  assertEquals(DETAIL_AMPLITUDES.bumps.normal, 0.08);
  assertEquals(DETAIL_AMPLITUDES.fuzz, { albedoL: 0.04, normal: 0.15, emissive: [0, 0] });
  assertEquals(DETAIL_AMPLITUDES.glints.emissive, [0.5, 1.5]);
  assertEquals(DETAIL_AMPLITUDES.brush.normal, 0.05);
});

Deno.test("every family except emissive and gelWater has a visible recipe", () => {
  for (const family of MATERIAL_FAMILIES) {
    const recipe = FAMILY_DETAIL_RECIPE[family];
    const amplitude = DETAIL_AMPLITUDES[recipe];
    const visible = amplitude.albedoL > 0 || amplitude.normal > 0 || amplitude.emissive[1] > 0;
    assertEquals(visible, family !== "emissive" && family !== "gelWater", family);
  }
});

Deno.test("feature size maps to cycles per meter; the seed maps into a small noise offset", () => {
  assertAlmostEquals(detailFrequency(0.005), 200, 1e-9);
  assertEquals(Number.isFinite(detailFrequency(0)), true);
  const offset = detailSeedOffset(0xdeadbeef);
  assertEquals(offset >= 0 && offset < 256, true);
  assertEquals(detailSeedOffset(0xdeadbeef), offset);
});
