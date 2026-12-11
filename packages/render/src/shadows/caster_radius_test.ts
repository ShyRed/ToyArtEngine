import { assertAlmostEquals, assertEquals } from "@std/assert";
import { qualitySettings } from "../quality.ts";
import { casterRadiusM, farCasterMinRadiusM } from "./caster_radius.ts";

Deno.test("casterRadiusM: geometry radius × world scale × instance scale", () => {
  assertEquals(casterRadiusM(0.5, 2, 1.5), 1.5);
  assertEquals(casterRadiusM(1, 1, 1), 1);
  assertEquals(casterRadiusM(2, -1, 1), 2, "a mirrored scale still has its size");
});

Deno.test("farCasterMinRadiusM: half the texel diameter in metres", () => {
  assertEquals(farCasterMinRadiusM(8, 128, 2048), 0.25);
  assertAlmostEquals(farCasterMinRadiusM(6, 100, 1024), (6 * 100) / 1024 / 2, 1e-12);
});

Deno.test("farCasterMinRadiusM: no limit without texels or a shadow map", () => {
  assertEquals(farCasterMinRadiusM(0, 128, 2048), 0);
  assertEquals(farCasterMinRadiusM(8, 128, 0), 0);
  assertEquals(farCasterMinRadiusM(8, 0, 2048), 0);
  const low = qualitySettings("low");
  assertEquals(farCasterMinRadiusM(low.shadowFarCasterTexels, 128, low.shadowMapSize), 0);
});

Deno.test("farCasterMinRadiusM: a caster at the limit is drawn, a smaller one is not", () => {
  const high = qualitySettings("high");
  const minRadius = farCasterMinRadiusM(high.shadowFarCasterTexels, 96, high.shadowMapSize);
  assertEquals(casterRadiusM(minRadius, 1, 1) >= minRadius, true);
  assertEquals(casterRadiusM(minRadius * 0.9, 1, 1) >= minRadius, false);
});
