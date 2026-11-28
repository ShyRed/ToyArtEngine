import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  dioramaPreset,
  linearSrgbToOklab,
  SHIPPED_PALETTES,
  srgbToLinear,
  storybookPreset,
  type StylePalette,
} from "@toyart/style";
import {
  createGradeParams,
  FLOOR_MIN_L,
  floorToe,
  gradeParamsFromVector,
  gradePixel,
  GRAIN_FPS,
  grainOffset,
  grainSeed,
  neutralToneMap,
  temperatureScale,
  vignetteMask,
} from "./grade_params.ts";
import { styleVectorOf } from "./style_vector_fixture.ts";
import { createLinearRgb, type LinearRgb, luminance } from "./style_vector_reads.ts";

function hexToLinear(hex: string): LinearRgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return createLinearRgb(
    srgbToLinear(((value >> 16) & 255) / 255),
    srgbToLinear(((value >> 8) & 255) / 255),
    srgbToLinear((value & 255) / 255),
  );
}

function encodedLightness(encoded: LinearRgb): number {
  const lab = linearSrgbToOklab(
    srgbToLinear(encoded.r),
    srgbToLinear(encoded.g),
    srgbToLinear(encoded.b),
    new Float64Array(3),
  );
  return lab[0];
}

function encode(linear: LinearRgb): LinearRgb {
  const toSrgb = (v: number) => {
    const c = Math.min(Math.max(v, 0), 1);
    return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  };
  return createLinearRgb(toSrgb(linear.r), toSrgb(linear.g), toSrgb(linear.b));
}

Deno.test("temperatureScale: +4 % warms red, cools blue, keeps luminance", () => {
  const scale = temperatureScale(0.04, createLinearRgb());
  assert(scale.r > 1 && scale.b < 1);
  assertAlmostEquals(scale.r / scale.g, 1.04, 1e-12);
  assertAlmostEquals(scale.b / scale.g, 0.96, 1e-12);
  assertAlmostEquals(luminance(scale.r, scale.g, scale.b), 1, 1e-12);
  const neutral = temperatureScale(0, createLinearRgb());
  assertEquals([neutral.r, neutral.g, neutral.b], [1, 1, 1]);
});

Deno.test("gradeParamsFromVector: Diorama grade values (lift, gain, saturation, contrast, vignette, grain)", () => {
  const params = gradeParamsFromVector(styleVectorOf("diorama"), createGradeParams());
  const grade = dioramaPreset.post.grade;
  assertAlmostEquals(params.liftAmount, grade.liftAmount, 1e-9);
  assertAlmostEquals(params.saturation, grade.saturation, 1e-9);
  assertAlmostEquals(params.contrast, grade.contrast, 1e-9);
  assertAlmostEquals(params.vignetteIntensity, dioramaPreset.post.vignette.intensity, 1e-9);
  assertAlmostEquals(params.grain, dioramaPreset.post.grain, 1e-9);
  const lift = hexToLinear("#F4EEFF");
  assertAlmostEquals(params.liftColor.r, lift.r, 1e-6);
  // gain #FFF6E8 at 5 %: the normalized gain mixed 5 % toward it.
  const gain = hexToLinear("#FFF6E8");
  const brightest = Math.max(gain.r, gain.g, gain.b);
  assertAlmostEquals(params.gainScale.b, 1 + (gain.b / brightest - 1) * grade.gainAmount, 1e-6);
  assertAlmostEquals(params.gainScale.r, 1, 1e-6);
});

Deno.test("gradePixel: hand-computed grade of a mid grey without vignette or grain", () => {
  const params = createGradeParams();
  params.saturation = 1;
  params.contrast = 2;
  const encoded = encode(createLinearRgb(0.2, 0.2, 0.2));
  const out = gradePixel(encoded, params, 0, 0, createLinearRgb());
  const l = encodedLightness(encoded);
  assertAlmostEquals(encodedLightness(out), floorToe(0.6 + (l - 0.6) * 2), 2e-3);
  // Neutral params change nothing.
  const neutral = gradePixel(encoded, createGradeParams(), 0, 0, createLinearRgb());
  assertAlmostEquals(neutral.r, encoded.r, 1e-6);
});

Deno.test("gradePixel: OKLab saturation scales chroma and keeps lightness", () => {
  const params = createGradeParams();
  params.saturation = 0;
  const encoded = encode(createLinearRgb(0.5, 0.2, 0.1));
  const out = gradePixel(encoded, params, 0, 0, createLinearRgb());
  assertAlmostEquals(out.r, out.g, 2e-3);
  assertAlmostEquals(out.g, out.b, 2e-3);
  assertAlmostEquals(encodedLightness(out), encodedLightness(encoded), 2e-3);
});

Deno.test("floorToe: continuous at 0.30, maps 0 to 0.22, identity above", () => {
  assertEquals(floorToe(0), FLOOR_MIN_L);
  assertAlmostEquals(floorToe(0.3 - 1e-9), 0.3, 1e-8);
  assertEquals(floorToe(0.3), 0.3);
  assertEquals(floorToe(0.7), 0.7);
  assertAlmostEquals(floorToe(0.15), 0.26, 1e-12);
  assertEquals(
    floorToe(-0.05),
    FLOOR_MIN_L,
    "contrast or grain below L 0 still lands on the floor",
  );
});

Deno.test("vignetteMask: 0 at the center, 1 in the corners", () => {
  assertEquals(vignetteMask(0.5, 0.5, 16 / 9, 0.55), 0);
  assertEquals(vignetteMask(0, 0, 16 / 9, 0.55), 1);
  assertAlmostEquals(vignetteMask(1, 1, 1, 0.5), 1, 1e-5);
});

/** Every slot of a palette, plus its ink. */
function colorsOf(palette: Readonly<StylePalette>): string[] {
  return [...Object.values(palette.slots), palette.ink, palette.shadowTint];
}

Deno.test("grade: every slot of both presets and every shipped palette stays at L >= 0.22, lit and shadowed", () => {
  const palettes: Readonly<StylePalette>[] = [
    dioramaPreset.palette,
    storybookPreset.palette,
    ...Object.values(SHIPPED_PALETTES),
  ];
  for (const preset of [dioramaPreset, storybookPreset]) {
    const params = gradeParamsFromVector(styleVectorOf(preset), createGradeParams());
    const shadows = preset.lighting.shadows;
    // Darkest case: the corner of the vignette and the most negative grain.
    const mask = vignetteMask(
      0,
      0,
      16 / 9,
      params.vignetteIntensity > 0 ? params.vignetteSmoothness : 0.5,
    );
    const grain = grainOffset(0, params.grain);
    let darkest = 1;
    for (const palette of palettes) {
      for (const hex of colorsOf(palette)) {
        const lit = hexToLinear(hex);
        // The shadow band: the lighting model's floor keeps minBrightness × lit.
        const shadowed = createLinearRgb(
          lit.r * shadows.minBrightness,
          lit.g * shadows.minBrightness,
          lit.b * shadows.minBrightness,
        );
        for (const color of [lit, shadowed]) {
          const toneMapped = neutralToneMap(color, createLinearRgb());
          const out = gradePixel(encode(toneMapped), params, mask, grain, createLinearRgb());
          const l = encodedLightness(out);
          darkest = Math.min(darkest, l);
          assert(l >= FLOOR_MIN_L - 2e-3, `${preset.id} ${hex}: L ${l.toFixed(4)}`);
        }
      }
    }
    // Pure black graded with the strongest vignette and grain still lands on the floor.
    const black = gradePixel(encode(createLinearRgb()), params, 1, grain, createLinearRgb());
    assert(encodedLightness(black) >= FLOOR_MIN_L - 2e-3);
    assert(darkest < 0.6, "the sweep reaches dark colors");
  }
});

Deno.test("grade: grain never crosses the floor", () => {
  const params = createGradeParams();
  params.grain = 0.04;
  for (const hash of [0, 0.25, 0.5, 1]) {
    const out = gradePixel(
      encode(createLinearRgb()),
      params,
      0,
      grainOffset(hash, params.grain),
      createLinearRgb(),
    );
    assert(encodedLightness(out) >= FLOOR_MIN_L - 2e-3);
  }
});

Deno.test("neutralToneMap: mirrors three's Khronos PBR Neutral (identity-ish below the knee)", () => {
  const dark = neutralToneMap(createLinearRgb(0.2, 0.3, 0.4), createLinearRgb());
  assertAlmostEquals(dark.r, 0.2 - 0.04, 1e-12);
  const bright = neutralToneMap(createLinearRgb(4, 4, 4), createLinearRgb());
  assert(bright.r < 1 && bright.r > 0.9);
});

Deno.test("grainSeed: every pixel of a 1920 px row keeps its own seed after hours of Tick time", () => {
  for (const seconds of [60, 600, 3600, 6 * 3600, 30 * 3600]) {
    const frame = Math.floor(seconds * GRAIN_FPS);
    const seeds = new Set<number>();
    for (let x = 0; x < 1920; x++) seeds.add(grainSeed(x, 1079, frame));
    assertEquals(seeds.size, 1920, `${seconds} s`);
    for (const seed of seeds) assert(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32);
  }
  assertEquals(grainSeed(3, 2, 1), 3 + 2 * 4099 + 7919);
});
