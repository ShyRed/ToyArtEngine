import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { dioramaPreset, srgbToLinear, storybookPreset, styleChannel } from "@toyart/style";
import {
  aoComposite,
  createPostParams,
  effectiveAntialias,
  postParamsFromVector,
  postStages,
  referenceScale,
} from "./post_params.ts";
import { EDGE_INK_STRENGTH } from "../outline/outline_params.ts";
import { styleVectorOf } from "./style_vector_fixture.ts";
import { createLinearRgb } from "./style_vector_reads.ts";

function hexToLinear(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  return createLinearRgb(
    srgbToLinear(((value >> 16) & 255) / 255),
    srgbToLinear(((value >> 8) & 255) / 255),
    srgbToLinear((value & 255) / 255),
  );
}

Deno.test("postParamsFromVector: Diorama AO, bloom and edge weights", () => {
  const params = postParamsFromVector(styleVectorOf("diorama"), createPostParams());
  assertEquals(params.aoWeight, 1);
  assertAlmostEquals(params.aoIntensity, dioramaPreset.post.ao.intensity, 1e-9);
  assertAlmostEquals(params.aoRadius, dioramaPreset.post.ao.radius, 1e-9);
  assertAlmostEquals(params.aoStrength, dioramaPreset.lighting.shadows.aoStrength, 1e-9);
  assertAlmostEquals(params.minBrightness, dioramaPreset.lighting.shadows.minBrightness, 1e-9);
  assertAlmostEquals(params.bloomStrength, dioramaPreset.post.bloom.strength, 1e-9);
  assertAlmostEquals(params.bloomThreshold, dioramaPreset.post.bloom.threshold, 1e-9);
  // Both presets have the environment outline target off: the edge pass is weighted to 0.
  assertEquals(params.edgeWeight, 0);
});

Deno.test("postParamsFromVector: aoTintNorm is the linear AO tint with its brightest channel 1", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    const params = postParamsFromVector(styleVectorOf(preset), createPostParams());
    const tint = hexToLinear(preset.palette.aoTint);
    const brightest = Math.max(tint.r, tint.g, tint.b);
    assertAlmostEquals(params.aoTintNorm.r, tint.r / brightest, 1e-6);
    assertAlmostEquals(params.aoTintNorm.g, tint.g / brightest, 1e-6);
    assertAlmostEquals(params.aoTintNorm.b, tint.b / brightest, 1e-6);
    assertAlmostEquals(
      Math.max(params.aoTintNorm.r, params.aoTintNorm.g, params.aoTintNorm.b),
      1,
      1e-9,
    );
  }
});

Deno.test("postParamsFromVector: a disabled effect weights its strength to 0", () => {
  const vector = styleVectorOf("diorama");
  vector[styleChannel("post.bloom.enabled")] = 0;
  vector[styleChannel("post.ao.enabled")] = 0;
  vector[styleChannel("outline.targets=environment")] = 1;
  const params = postParamsFromVector(vector, createPostParams());
  assertEquals(params.bloomStrength, 0);
  assertEquals(params.aoWeight, 0);
  assertEquals(params.edgeWeight, EDGE_INK_STRENGTH, "0.3 · w(enabled) · w(environment), §7.2");
});

Deno.test("aoComposite: aoStrength × occlusion moves color toward the tint", () => {
  const params = postParamsFromVector(styleVectorOf("diorama"), createPostParams());
  const white = createLinearRgb(1, 1, 1);
  const noFloor = createLinearRgb(0, 0, 0);
  const out = createLinearRgb();
  aoComposite(white, 1, noFloor, params, out);
  assertEquals([out.r, out.g, out.b], [1, 1, 1]); // no occlusion, no change
  aoComposite(white, 0, noFloor, params, out);
  const amount = params.aoStrength * params.aoIntensity;
  assertAlmostEquals(out.r, 1 + (params.aoTintNorm.r - 1) * amount, 1e-9);
  assertAlmostEquals(out.b, 1 + (params.aoTintNorm.b - 1) * amount, 1e-9);
  assert(out.r < 1 && out.g < 1, "full occlusion darkens toward the cool AO tint");
});

Deno.test("aoComposite: shadow + blob + full AO never drop below minBrightness × lit (floor MRT)", () => {
  for (const id of ["diorama", "storybook"] as const) {
    const params = postParamsFromVector(styleVectorOf(id), createPostParams());
    const lit = createLinearRgb(0.6, 0.45, 0.3);
    // A shadowed inner corner: cast shadow, then a dark blob at full opacity, then full occlusion.
    const shadowed = createLinearRgb(lit.r * 0.35, lit.g * 0.35, lit.b * 0.4);
    const blob = 0.05;
    const darkened = createLinearRgb(shadowed.r * blob, shadowed.g * blob, shadowed.b * blob);
    const floor = createLinearRgb(
      lit.r * params.minBrightness,
      lit.g * params.minBrightness,
      lit.b * params.minBrightness,
    );
    const out = aoComposite(darkened, 0, floor, params, createLinearRgb());
    assert(out.r >= floor.r && out.g >= floor.g && out.b >= floor.b, id);
    assertAlmostEquals(out.r / lit.r, params.minBrightness, 1e-9);
  }
});

Deno.test("postStages: AO absent on low, present on medium/high; MRT on medium/high", () => {
  const low = postStages("low", "webgpu");
  assertEquals([low.mrt, low.aoSamples, low.bloomResolution, low.edgePass], [false, 0, 0, false]);
  assertEquals([low.fxaa, low.samples, low.dof], [true, 0, "lite"]);
  const medium = postStages("medium", "webgpu");
  assertEquals([medium.mrt, medium.aoSamples, medium.edgePass, medium.samples], [
    true,
    8,
    false,
    4,
  ]);
  const high = postStages("high", "webgl2");
  assertEquals([high.mrt, high.aoSamples, high.edgePass, high.samples, high.fxaa], [
    true,
    16,
    true,
    4,
    false,
  ]);
});

Deno.test("effectiveAntialias: WebGL2 downgrades medium to FXAA only", () => {
  assertEquals(effectiveAntialias("medium", "webgpu"), "msaa4");
  assertEquals(effectiveAntialias("medium", "webgl2"), "fxaa");
  assertEquals(effectiveAntialias("high", "webgl2"), "msaa4");
  assertEquals(effectiveAntialias("low", "webgpu"), "fxaa");
  assertEquals(postStages("medium", "webgl2").fxaa, true);
});

Deno.test("referenceScale: viewport height over 1080", () => {
  assertEquals(referenceScale(1080), 1);
  assertEquals(referenceScale(360), 1 / 3);
  assertEquals(referenceScale(0), 1);
});
