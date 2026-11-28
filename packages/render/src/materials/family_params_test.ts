/**
 * Per-family uniform values come from the Style Vector (STY-08, M03 contract §6.2).
 *
 * @module
 */

import { assertEquals, assertNotEquals } from "@std/assert";
import { MATERIAL_FAMILIES } from "@toyart/style";
import {
  createFamilyParams,
  FAMILY_PARAM_NAMES,
  familyDetailSeed,
  readFamilyParams,
} from "./family_params.ts";
import { styleVectorOf } from "./style_state_fixture.ts";

const diorama = styleVectorOf("diorama");
const storybook = styleVectorOf("storybook");

Deno.test("readFamilyParams copies a family's authored values (Diorama felt)", () => {
  const felt = readFamilyParams(diorama, "felt", createFamilyParams());
  assertEquals(felt.roughness, 0.95);
  assertEquals(felt.wrap, 0.35);
  assertEquals(felt.sheenAmount, 0.8);
  assertEquals(felt.sheenRoughness, 0.6);
  assertEquals(felt.sheenLighten, 0.3);
  assertEquals(felt.detailScale, 0.002);
  assertEquals(felt.detailStrength, 1);
  assertEquals(felt.specularWeight, 0);
});

Deno.test("absent terms read as 0, absent wrap as shading.wrap, absent emissive as (0, 1, 0)", () => {
  const felt = readFamilyParams(diorama, "felt", createFamilyParams());
  assertEquals([felt.clearcoatAmount, felt.clearcoatRoughness], [0, 0]);
  assertEquals(
    [felt.emissiveIntensity, felt.emissivePulsePeriodS, felt.emissivePulseAmount],
    [0, 1, 0],
  );
  const gel = readFamilyParams(diorama, "gelWater", createFamilyParams());
  assertEquals(gel.wrap, 0.3, "gelWater has no wrap: Diorama shading.wrap");
  const lamp = readFamilyParams(diorama, "emissive", createFamilyParams());
  assertEquals([lamp.emissiveIntensity, lamp.emissivePulsePeriodS], [2, 2]);
});

Deno.test("presets differ where authored: Storybook's collectible glows", () => {
  const story = readFamilyParams(storybook, "collectible", createFamilyParams());
  const dio = readFamilyParams(diorama, "collectible", createFamilyParams());
  assertEquals(story.emissiveIntensity, 0.4);
  assertEquals(dio.emissiveIntensity, 0);
});

Deno.test("every family reads a finite value for every name", () => {
  const params = createFamilyParams();
  for (const family of MATERIAL_FAMILIES) {
    readFamilyParams(storybook, family, params);
    for (const name of FAMILY_PARAM_NAMES) {
      assertEquals(Number.isFinite(params[name]), true, `${family}.${name}`);
    }
  }
});

Deno.test("detail seeds are constant per family and differ between families", () => {
  assertEquals(familyDetailSeed("felt"), familyDetailSeed("felt"));
  assertNotEquals(familyDetailSeed("felt"), familyDetailSeed("clay"));
});
