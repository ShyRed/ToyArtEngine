import { assertAlmostEquals, assertEquals } from "@std/assert";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { resolveStyleSpec } from "../style_spec.ts";
import { blendWeight, lerpMasked, lerpVectors, weightedMean } from "./blend_vectors.ts";
import { encodeStyle } from "./encode_style.ts";
import { hexToOklab } from "./oklab.ts";
import { meanPalette, paletteEntries, PaletteSlotIndex } from "./palette_vector.ts";
import { STYLE_LAYOUT, styleChannel } from "./style_layout.ts";

const size = STYLE_LAYOUT.size;
const yaw = styleChannel("camera.yawDeg");
const key = styleChannel("lighting.key.intensity");
const toon = styleChannel("shading.mode=toon");
const rim = styleChannel("rim.color");

function vectorWith(values: Record<number, number>): Float64Array {
  const vector = new Float64Array(size);
  for (const [offset, value] of Object.entries(values)) vector[Number(offset)] = value;
  return vector;
}

Deno.test("lerpMasked: scalars and weights linearly, only masked floats", () => {
  const v = vectorWith({ [key]: 2, [toon]: 0, [yaw]: 10 });
  const x = vectorWith({ [key]: 4, [toon]: 1, [yaw]: 50 });
  const mask = new Uint8Array(size);
  mask[key] = 1;
  mask[toon] = 1;
  lerpMasked(v, x, blendWeight(0.25), mask);
  assertEquals([v[key], v[toon], v[yaw]], [2.5, 0.25, 10]);
  lerpMasked(v, x, blendWeight(1), null);
  assertEquals([v[key], v[toon], v[yaw]], [4, 1, 50]);
});

Deno.test("angles take the shortest path, also across 0°/360° (350° <-> 10°)", () => {
  const v = vectorWith({ [yaw]: 350 });
  lerpMasked(v, vectorWith({ [yaw]: 10 }), blendWeight(0.5), null);
  assertAlmostEquals(v[yaw], 360, 1e-9);
  const out = new Float64Array(size);
  lerpVectors(out, vectorWith({ [yaw]: 10 }), vectorWith({ [yaw]: 350 }), blendWeight(0.25));
  assertAlmostEquals(out[yaw], 5, 1e-9);
  lerpVectors(out, vectorWith({ [yaw]: 0 }), vectorWith({ [yaw]: 90 }), blendWeight(0.5));
  assertAlmostEquals(out[yaw], 45, 1e-9);
});

Deno.test("colors lerp per OKLab component", () => {
  const a = hexToOklab("#FF0000");
  const b = hexToOklab("#0000FF");
  const v = new Float64Array(size);
  const x = new Float64Array(size);
  v.set(a, rim);
  x.set(b, rim);
  lerpMasked(v, x, blendWeight(0.5), null);
  for (let c = 0; c < 3; c++) assertAlmostEquals(v[rim + c], (a[c] + b[c]) / 2, 1e-12);
});

Deno.test("weightedMean: weighted sums, circular mean for angles, equal values stay exact", () => {
  const out = new Float64Array(size);
  const a = vectorWith({ [key]: 2.2, [yaw]: 350 });
  const b = vectorWith({ [key]: 2.6, [yaw]: 30 });
  weightedMean(out, [a, b], [0.5, 0.5]);
  assertAlmostEquals(out[key], 2.4, 1e-12);
  assertAlmostEquals(out[yaw], 370, 1e-9); // circular mean of 350° and 30° is 10°, next to 350°
  weightedMean(out, [a, b], [0.75, 0.25]);
  assertAlmostEquals(out[key], 2.3, 1e-12);
  const same = vectorWith({ [yaw]: 225, [key]: 0.1 });
  weightedMean(out, [same, same.slice()], [0.3, 0.7]);
  assertEquals([out[yaw], out[key]], [225, 0.1]);
});

Deno.test("branch-local DoF channels average only contributors with that branch", () => {
  const d = encodeStyle(dioramaPreset);
  const s = encodeStyle(storybookPreset);
  const out = new Float64Array(size);
  weightedMean(out, [d, s], [0.7, 0.3]);
  const tiltBlur = styleChannel("post.dof.tiltShift.maxBlurPx");
  const stageBlur = styleChannel("post.dof.stage.maxBlurPx");
  // Only Diorama has tiltShift, only Storybook has stage: each keeps its full value.
  assertEquals(out[tiltBlur], d[tiltBlur]);
  assertEquals(out[stageBlur], s[stageBlur]);
  assertAlmostEquals(out[styleChannel("post.dof.mode=tiltShift")], 0.7, 1e-12);
  assertAlmostEquals(out[styleChannel("post.dof.mode=stage")], 0.3, 1e-12);
  // A masked override touching the branch lerps that branch only.
  const mask = new Uint8Array(size);
  mask[tiltBlur] = 1;
  const x = out.slice();
  x[tiltBlur] = 1;
  x[stageBlur] = 99;
  lerpMasked(out, x, blendWeight(0.5), mask);
  assertEquals([out[tiltBlur], out[stageBlur]], [(d[tiltBlur] + 1) / 2, s[stageBlur]]);
});

Deno.test("a slot defined by one of two base presets keeps its full value", () => {
  const index = new PaletteSlotIndex();
  const d = paletteEntries(dioramaPreset.palette.slots, index);
  const s = paletteEntries(storybookPreset.palette.slots, index);
  const palette = meanPalette([d, s], [0.5, 0.5], index.size);
  const canopy = index.indexOf("canopy");
  const grassCap = index.indexOf("grass-cap");
  assertEquals(
    Array.from(palette.values.subarray(canopy * 3, canopy * 3 + 3)),
    Array.from(hexToOklab("#5DB462")),
  );
  assertEquals(
    Array.from(palette.values.subarray(grassCap * 3, grassCap * 3 + 3)),
    Array.from(hexToOklab(storybookPreset.palette.slots["grass-cap"])),
  );
  const cream = index.indexOf("cream");
  const mid = hexToOklab(dioramaPreset.palette.slots.cream).map((v, c) =>
    (v + hexToOklab(storybookPreset.palette.slots.cream)[c]) / 2
  );
  for (let c = 0; c < 3; c++) assertAlmostEquals(palette.values[cream * 3 + c], mid[c], 1e-12);
});

Deno.test("discrete fields: the heaviest preset wins, ties go to the later key", () => {
  assertEquals(resolveStyleSpec({ blend: { diorama: 0.6, storybook: 0.4 } }).shading.mode, "soft");
  assertEquals(resolveStyleSpec({ blend: { diorama: 0.4, storybook: 0.6 } }).shading.mode, "toon");
  assertEquals(resolveStyleSpec({ blend: { diorama: 0.5, storybook: 0.5 } }).shading.mode, "toon");
  assertEquals(resolveStyleSpec({ blend: { storybook: 0.5, diorama: 0.5 } }).shading.mode, "soft");
  assertEquals(resolveStyleSpec({ blend: { diorama: 0.5, storybook: 0.5 } }).id, "storybook");
});

Deno.test("weightedMean: two angle contributors give the shortest-path lerp at any weight", () => {
  const out = new Float64Array(size);
  const a = vectorWith({ [yaw]: 20 });
  const b = vectorWith({ [yaw]: 90 });
  for (const share of [0.1, 0.25, 0.75, 0.9]) {
    weightedMean(out, [a, b], [1 - share, share]);
    const lerped = new Float64Array(size);
    lerpVectors(lerped, a, b, blendWeight(share));
    assertAlmostEquals(out[yaw], lerped[yaw], 1e-9, `share ${share}`);
  }
  weightedMean(out, [vectorWith({ [yaw]: 350 }), vectorWith({ [yaw]: 30 })], [0.75, 0.25]);
  assertAlmostEquals(out[yaw], 360, 1e-9, "across 0°, next to the first contributor");
});
