/**
 * Toon parameters from a Style Preset (REN-08) and the toy lighting model's rules (STY-08, M03
 * contract §6.3), checked on its scalar reference (`toy_lighting_math.ts`) with the shipped
 * presets' Style Vectors.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaStyleFixture } from "../../testdata/diorama_style_fixture.ts";
import { toonParamsFromStyle, toonSurfaceFromStyle } from "./toon_params.ts";
import {
  linearSrgbToOklab,
  MATERIAL_FAMILIES,
  oklabToLinearSrgb,
  styleChannel,
  type StylePresetId,
} from "@toyart/style";
import { createFamilyParams, readFamilyParams } from "./family_params.ts";
import { styleFixture } from "./style_state_fixture.ts";
import {
  edgeHighlightLightness,
  emissiveFactor,
  rimAmount,
  shadowFloor,
  toyDiffuse,
  toySpecular,
} from "./toy_lighting_math.ts";

Deno.test("toonParamsFromStyle: Diorama is soft shading (toonMix 0) with no bands", () => {
  const params = toonParamsFromStyle(dioramaStyleFixture());
  assertEquals(params.toonMix, 0);
  assertEquals(params.wrap, 0.3);
  assertEquals(params.bandCount, 0);
  assertEquals(params.bandThresholds, [1, 1, 1, 1]);
  assertEquals(params.bandValues, [1, 1, 1, 1, 1]);
  assertEquals(params.bandSoftness, 0);
});

Deno.test("toonParamsFromStyle: copies specular, shadow, rim and gradient values", () => {
  const params = toonParamsFromStyle(dioramaStyleFixture());
  assertEquals(params.specular, { threshold: 0.92, softness: 0.04, intensity: 0.25 });
  assertEquals(params.shadowTint, "#5A5B9E");
  assertEquals(params.shadowStrength, 0.45);
  assertEquals(params.minBrightness, 0.58);
  assertEquals(params.rim, { power: 3, intensity: 0.35, color: "#EAF4FF" });
  assertEquals(params.gradient, { top: 0.06, bottom: -0.1 });
});

Deno.test("toonParamsFromStyle: toon mode sets toonMix 1 and pads 3 bands to the fixed layout", () => {
  const style = dioramaStyleFixture();
  style.shading.mode = "toon";
  style.shading.bands = { thresholds: [0.35, 0.7], values: [0.55, 0.8, 1], softness: 0.03 };
  const params = toonParamsFromStyle(style);
  assertEquals(params.toonMix, 1);
  assertEquals(params.bandCount, 3);
  assertEquals(params.bandThresholds, [0.35, 0.7, 1, 1]);
  assertEquals(params.bandValues, [0.55, 0.8, 1, 1, 1]);
  assertEquals(params.bandSoftness, 0.03);
});

Deno.test("toonParamsFromStyle: two bands use one threshold", () => {
  const style = dioramaStyleFixture();
  style.shading.mode = "toon";
  style.shading.bands = { thresholds: [0.5], values: [0.6, 1], softness: 0.02 };
  const params = toonParamsFromStyle(style);
  assertEquals(params.bandCount, 2);
  assertEquals(params.bandThresholds, [0.5, 1, 1, 1]);
  assertEquals(params.bandValues, [0.6, 1, 1, 1, 1]);
});

Deno.test("toonParamsFromStyle: five bands fill the layout exactly; more are cut to five", () => {
  const style = dioramaStyleFixture();
  style.shading.mode = "toon";
  style.shading.bands = {
    thresholds: [0.2, 0.4, 0.6, 0.8],
    values: [0.5, 0.6, 0.7, 0.8, 0.9],
    softness: 0.01,
  };
  const five = toonParamsFromStyle(style);
  assertEquals(five.bandCount, 5);
  assertEquals(five.bandThresholds, [0.2, 0.4, 0.6, 0.8]);
  assertEquals(five.bandValues, [0.5, 0.6, 0.7, 0.8, 0.9]);

  style.shading.bands = {
    thresholds: [0.1, 0.2, 0.3, 0.4, 0.5],
    values: [0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
    softness: 0.01,
  };
  const six = toonParamsFromStyle(style);
  assertEquals(six.bandCount, 5);
  assertEquals(six.bandThresholds, [0.1, 0.2, 0.3, 0.4]);
  assertEquals(six.bandValues, [0.4, 0.5, 0.6, 0.7, 0.8]);
});

Deno.test("toonParamsFromStyle: no specular section means no highlight", () => {
  const style = dioramaStyleFixture();
  delete style.shading.specular;
  assertEquals(toonParamsFromStyle(style).specular.intensity, 0);
});

Deno.test("toonSurfaceFromStyle: resolves a palette slot and takes the family's values", () => {
  const surface = toonSurfaceFromStyle(dioramaStyleFixture(), "vinyl", "coral");
  assertEquals(surface, { color: "#FF7B6B", roughness: 0.4, metalness: 0, wrap: 0.25 });
});

Deno.test("toonSurfaceFromStyle: a hex color passes through; a family without wrap gives -1", () => {
  const surface = toonSurfaceFromStyle(dioramaStyleFixture(), "emissive", "#123456");
  assertEquals(surface, { color: "#123456", roughness: 0.5, metalness: 0, wrap: -1 });
});

Deno.test("toonSurfaceFromStyle: an unknown palette slot throws TAE4002", () => {
  const error = assertThrows(() => toonSurfaceFromStyle(dioramaStyleFixture(), "vinyl", "corall"));
  assertEquals(isToyArtError(error, "TAE4002"), true);
});

const PRESETS: readonly StylePresetId[] = ["diorama", "storybook"];

function channel(vector: Readonly<Float64Array>, path: string): number {
  return vector[styleChannel(path)];
}

function specularOf(
  vector: Readonly<Float64Array>,
  family: string,
  nDotH: number,
  toonMix?: number,
) {
  const params = readFamilyParams(vector, family as "vinyl", createFamilyParams());
  return toySpecular({
    nDotH,
    nDotL: 0.8,
    roughness: params.roughness,
    clearcoatAmount: params.clearcoatAmount,
    clearcoatRoughness: params.clearcoatRoughness,
    toonMix: toonMix ?? channel(vector, "shading.mode=toon"),
    threshold: channel(vector, "shading.specular.threshold"),
    softness: channel(vector, "shading.specular.softness"),
    intensity: channel(vector, "shading.specular.intensity"),
    specularWeight: params.specularWeight,
  });
}

Deno.test("specular follows specularWeight: wood, felt, clay, fabric and paper have none", () => {
  for (const preset of PRESETS) {
    const vector = styleFixture(preset).style.vector;
    for (const family of ["wood", "felt", "clay", "fabric", "paper"]) {
      assertEquals(specularOf(vector, family, 1), 0, `${preset} ${family}`);
    }
    assertEquals(specularOf(vector, "vinyl", 1) > 0, true, `${preset} vinyl`);
    assertEquals(specularOf(vector, "ceramic", 1) > 0, true, `${preset} ceramic`);
  }
});

Deno.test("toonMix 0 gives the broad lobe, toonMix 1 the thresholded blob", () => {
  const vector = styleFixture("storybook").style.vector;
  // Just below the toon threshold (0.92 - softness): the soft lobe of a satin vinyl still shows.
  assertEquals(specularOf(vector, "vinyl", 0.85, 0) > 0.01, true, "soft lobe at toonMix 0");
  assertEquals(specularOf(vector, "vinyl", 0.85, 1), 0, "no blob below the threshold");
  // The full blob is the preset's intensity scaled by vinyl's specularWeight (0.3 since M21).
  const intensity = channel(vector, "shading.specular.intensity");
  const weight = readFamilyParams(vector, "vinyl", createFamilyParams()).specularWeight;
  assertAlmostEquals(weight, 0.3, 1e-6, "vinyl specularWeight");
  assertAlmostEquals(specularOf(vector, "vinyl", 0.999, 1), intensity * weight, 1e-6, "full blob");
});

Deno.test("toon bands read shading.wrap, so every family's terminator sits where the bands were tuned", () => {
  const vector = styleFixture("storybook").style.vector;
  const common = {
    shadingWrap: channel(vector, "shading.wrap"),
    toonMix: 1,
    thresholds: [0, 1, 2, 3].map((i) => channel(vector, `shading.bands.thresholds.${i}`)),
    values: [0, 1, 2, 3, 4].map((i) => channel(vector, `shading.bands.values.${i}`)),
    softness: channel(vector, "shading.bands.softness"),
    keyShadow: 1,
    metalness: 0,
  };
  for (const nDotL of [-0.4, -0.1, 0, 0.2, 0.5, 0.9]) {
    const clay = toyDiffuse({ ...common, nDotL, wrap: 0.4 });
    const ceramic = toyDiffuse({ ...common, nDotL, wrap: 0.05 });
    assertAlmostEquals(clay, ceramic, 1e-12, `N·L ${nDotL}`);
  }
  // A key shadow snaps a lit pixel to the darkest band.
  const shadowed = toyDiffuse({ ...common, nDotL: 0.9, wrap: 0.25, keyShadow: 0 });
  assertAlmostEquals(shadowed, common.values[0], 1e-9);
});

Deno.test("non-emissive families give finite, zero emission (period 1, amount 0)", () => {
  for (const preset of PRESETS) {
    const vector = styleFixture(preset).style.vector;
    for (const family of MATERIAL_FAMILIES) {
      const params = readFamilyParams(vector, family, createFamilyParams());
      for (const t of [0, 0.25, 1, 17.3]) {
        const value = emissiveFactor(
          params.emissiveIntensity,
          params.emissivePulsePeriodS,
          params.emissivePulseAmount,
          t,
        );
        assertEquals(Number.isFinite(value), true, `${preset} ${family} t=${t}`);
        if (params.emissiveIntensity === 0) assertEquals(value, 0);
      }
    }
  }
});

/** Ground slots of the shipped palettes the rim must not wash out. */
const GROUND_SLOTS = ["felt-grass", "felt-grass-light", "grass-shade", "sand-path", "soil"];

Deno.test("rim on an up-facing environment surface adds at most +0.08 L to every ground slot", () => {
  for (const preset of PRESETS) {
    const { style } = styleFixture(preset);
    const vector = style.vector;
    const rimLab = [0, 1, 2].map((i) => vector[styleChannel("rim.color") + i]);
    const rim = oklabToLinearSrgb(rimLab[0], rimLab[1], rimLab[2], new Float64Array(3));
    const keyElevation = channel(vector, "lighting.key.elevationDeg") * Math.PI / 180;
    const keyNdotL = Math.sin(keyElevation);
    const irradiance = litIrradiance(vector, keyNdotL);
    // Each preset's own camera (`camera.pitchDeg`; both presets carry the same numbers, §11.3).
    // The side-scroller rig looks along the ground at 4°, where the rim is meant to outline it.
    const cameras = [{ name: "preset camera", pitch: channel(vector, "camera.pitchDeg") }];
    for (const camera of cameras) {
      const amount = rimAmount({
        nDotV: Math.sin(camera.pitch * Math.PI / 180),
        power: channel(vector, "rim.power"),
        intensity: channel(vector, "rim.intensity"),
        rimScale: channel(vector, "rim.environmentScale"),
        maskLow: channel(vector, "rim.mask.0"),
        maskHigh: channel(vector, "rim.mask.1"),
        keyNdotL,
      });
      for (const slot of GROUND_SLOTS) {
        const index = style.paletteVector.indexOf(slot);
        if (index < 0) continue;
        const values = style.paletteVector.values;
        const albedo = oklabToLinearSrgb(
          values[index * 3],
          values[index * 3 + 1],
          values[index * 3 + 2],
          new Float64Array(3),
        );
        const lit = [0, 1, 2].map((i) => albedo[i] * irradiance[i]);
        const before = linearSrgbToOklab(lit[0], lit[1], lit[2], new Float64Array(3))[0];
        const withRim = lit.map((value, i) => value + rim[i] * amount);
        const after = linearSrgbToOklab(withRim[0], withRim[1], withRim[2], new Float64Array(3))[0];
        assertEquals(
          after - before <= 0.08,
          true,
          `${preset} ${camera.name} ${slot}: +${(after - before).toFixed(3)} L`,
        );
      }
    }
  }
});

/** Linear irradiance of an up-facing surface under key + hemisphere sky + ambient (three's 1/π BRDF). */
function litIrradiance(vector: Readonly<Float64Array>, keyNdotL: number): number[] {
  const color = (path: string) => {
    const offset = styleChannel(path);
    return oklabToLinearSrgb(vector[offset], vector[offset + 1], vector[offset + 2], [0, 0, 0]);
  };
  const key = color("lighting.key.color");
  const sky = color("lighting.hemisphere.sky");
  const ambient = color("lighting.ambient.color");
  const wrap = channel(vector, "shading.wrap");
  const wrapped = Math.min(1, Math.max(0, (keyNdotL + wrap) / (1 + wrap)));
  return [0, 1, 2].map((i) =>
    (key[i] * channel(vector, "lighting.key.intensity") * wrapped +
      sky[i] * channel(vector, "lighting.hemisphere.intensity") +
      ambient[i] * channel(vector, "lighting.ambient.intensity")) / Math.PI
  );
}

Deno.test("the painted edge highlight appears only on convex curvature", () => {
  assertEquals(edgeHighlightLightness(0.04, 100, 1), 0.04);
  assertEquals(edgeHighlightLightness(0.04, 100, -1), 0, "concave: none");
  assertEquals(edgeHighlightLightness(0.04, 5, 1), 0, "flat: none");
  const partial = edgeHighlightLightness(0.04, 25, 1);
  assertEquals(partial > 0 && partial < 0.04, true);
});

Deno.test("shadowFloor: a shadowed color never drops below litReference · minBrightness", () => {
  for (const id of ["diorama", "storybook"] as const) {
    const minBrightness =
      styleFixture(id).style.vector[styleChannel("lighting.shadows.minBrightness")];
    const lit = 0.8;
    // A fully shadowed, ink-tinted diffuse far below the floor is lifted to the floor exactly.
    assertAlmostEquals(shadowFloor(0.05, lit, minBrightness), lit * minBrightness, 1e-12, id);
    // A lit color above the floor is unchanged.
    assertEquals(shadowFloor(0.7, lit, minBrightness), 0.7);
  }
});
