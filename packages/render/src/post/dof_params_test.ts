import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  blurLevelMix,
  type BlurMix,
  CENTER_RANGE,
  createDofFocus,
  createDofParams,
  dofLevels,
  dofParamsFromVector,
  dofRadiusPx,
  highlightBoostFactor,
  stageRadius,
  stepDofFocus,
  tiltMask,
} from "./dof_params.ts";
import { styleVectorOf } from "./style_vector_fixture.ts";

const mix = (): BlurMix => [0, 0, 0];

Deno.test("dofParamsFromVector: Diorama is tilt-shift, Storybook is stage", () => {
  const diorama = dofParamsFromVector(styleVectorOf("diorama"), createDofParams());
  assertEquals([diorama.tiltWeight, diorama.stageWeight], [1, 0]);
  assertEquals(diorama.tiltMaxBlurPx, 7);
  assertEquals(diorama.depthFocusWeight, 0);
  const storybook = dofParamsFromVector(styleVectorOf("storybook"), createDofParams());
  assertEquals([storybook.tiltWeight, storybook.stageWeight], [0, 1]);
  assertEquals([storybook.stageMaxBlurPx, storybook.stageForegroundBlurPx], [2, 3]);
});

Deno.test("dofLevels: three fixed levels on high and medium, one lite level on low", () => {
  assertEquals(dofLevels("high").levels.map((level) => level.radiusPx), [1.5, 4, 12]);
  assertEquals(dofLevels("high").levels.map((level) => level.sigma), [0.85, 2, 3]);
  assertEquals(dofLevels("medium").levels.map((level) => level.radiusPx), [1.5, 3, 10]);
  assertEquals(dofLevels("lite").levels.length, 1);
  assertEquals(dofLevels("lite").levels[0].resolutionScale, 0.25);
});

Deno.test("blurLevelMix: 0.3–2 px land on the small level", () => {
  const levels = dofLevels("high");
  for (const radius of [0.3, 1, 1.5]) {
    const out = blurLevelMix(radius, levels, mix());
    assert(out[0] > 0 && out[1] === 0 && out[2] === 0, `${radius}`);
  }
  const two = blurLevelMix(2, levels, mix());
  assertEquals(two[0], 1);
  assert(two[1] > 0 && two[1] < 0.25 && two[2] === 0);
  assertEquals(blurLevelMix(0, levels, mix()), [0, 0, 0]);
  assertEquals(blurLevelMix(4, levels, mix()), [1, 1, 0]);
  assertEquals(blurLevelMix(12, levels, mix()), [1, 1, 1]);
  assertAlmostEquals(blurLevelMix(8, levels, mix())[2], 0.5, 1e-12);
});

Deno.test("blurLevelMix: lite mixes the one level in by r / 8", () => {
  const out = blurLevelMix(4, dofLevels("lite"), mix());
  assertEquals(out, [0.5, 0, 0]);
});

Deno.test("tiltMask: screen focus measured from the top (y = 0 is the top)", () => {
  const params = dofParamsFromVector(styleVectorOf("diorama"), createDofParams());
  const focus = createDofFocus();
  stepDofFocus(focus, 0.4, 28, 28, params.styleCenter, 0, true);
  assertEquals(tiltMask(params, focus, 0.4, 28), 0); // inside the band
  assertEquals(tiltMask(params, focus, 0.4 + params.band, 28), 0);
  assert(tiltMask(params, focus, 0, 28) > 0.9); // the top is almost fully blurred
  assert(tiltMask(params, focus, 0.4 + params.band + params.falloff / 2, 28) > 0.3);
  // Moving the center down moves the sharp band down.
  stepDofFocus(focus, 0.6, 28, 28, params.styleCenter, 0, true);
  assertEquals(tiltMask(params, focus, 0.6, 28), 0);
  assert(tiltMask(params, focus, 0.35, 28) > 0);
});

Deno.test("tiltMask: depth focus blurs far depths inside the band only with the depth weight", () => {
  const params = dofParamsFromVector(styleVectorOf("diorama"), createDofParams());
  const focus = createDofFocus();
  stepDofFocus(focus, 0.5, 20, 20, 0.5, 0, true);
  assertEquals(tiltMask(params, focus, 0.5, 40), 0);
  params.depthFocusWeight = 1;
  assertEquals(tiltMask(params, focus, 0.5, 40), 1);
  assertEquals(tiltMask(params, focus, 0.5, 21), 0); // < 1.5 m from focus stays sharp
});

Deno.test("stageRadius: sharp gameplay plane, blurred background and foreground", () => {
  const params = dofParamsFromVector(styleVectorOf("storybook"), createDofParams());
  const focus = createDofFocus();
  stepDofFocus(focus, null, 30, 30, 0.5, 0, true);
  assertEquals(stageRadius(params, focus, 30), 0);
  assertEquals(stageRadius(params, focus, 30 + params.stageFullDepth), params.stageMaxBlurPx);
  assertEquals(stageRadius(params, focus, 20), params.stageForegroundBlurPx);
  assertEquals(stageRadius(params, focus, 30 + params.stageStartDepth), 0);
});

Deno.test("dofRadiusPx: scales from 1080 p to the viewport height", () => {
  const params = dofParamsFromVector(styleVectorOf("diorama"), createDofParams());
  const focus = createDofFocus();
  stepDofFocus(focus, 0.5, 28, 28, 0.5, 0, true);
  assertEquals(dofRadiusPx(params, focus, 0, 28, 1080), 7);
  assertAlmostEquals(dofRadiusPx(params, focus, 0, 28, 360), 7 / 3, 1e-12);
});

Deno.test("stepDofFocus: smooths at 4/s, clamps to [0.35, 0.65], snaps when asked", () => {
  const focus = createDofFocus();
  stepDofFocus(focus, 0.5, 10, 10, 0.5, 1 / 60, false); // first Frame snaps
  assertEquals(focus.center, 0.5);
  stepDofFocus(focus, 0.9, 10, 10, 0.5, 1 / 60, false);
  assert(focus.center > 0.5 && focus.center < CENTER_RANGE[1]);
  stepDofFocus(focus, 0.9, 10, 10, 0.5, 0, true);
  assertEquals(focus.center, CENTER_RANGE[1]);
  stepDofFocus(focus, null, 10, 12, 0.42, 0, true);
  assertEquals([focus.center, focus.planeDepth], [0.42, 12]);
});

Deno.test("highlightBoostFactor: only bright blurred tilt-shift pixels", () => {
  const params = dofParamsFromVector(styleVectorOf("diorama"), createDofParams());
  assertEquals(highlightBoostFactor(params, 1, 0.5), 1);
  assertAlmostEquals(highlightBoostFactor(params, 1, 0.95), params.highlightBoost, 1e-12);
  assertEquals(highlightBoostFactor(params, 0, 0.95), 1);
});
