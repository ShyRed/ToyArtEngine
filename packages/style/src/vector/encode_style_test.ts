import { assertAlmostEquals, assertEquals } from "@std/assert";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { encodeStyle } from "./encode_style.ts";
import { hexToOklab } from "./oklab.ts";
import { styleChannel } from "./style_layout.ts";

Deno.test("encodeStyle writes scalars, weights, colors and padded bands", () => {
  const d = encodeStyle(dioramaPreset);
  const s = encodeStyle(storybookPreset);
  assertEquals(d[styleChannel("lighting.key.intensity")], 2.2);
  assertEquals(s[styleChannel("lighting.key.intensity")], 2.6);
  assertEquals([d[styleChannel("shading.mode=toon")], s[styleChannel("shading.mode=toon")]], [
    0,
    1,
  ]);
  assertEquals(d[styleChannel("outline.targets=characters")], 1);
  assertEquals(s[styleChannel("outline.targets=characters")], 0);
  assertEquals(d[styleChannel("post.dof.mode=tiltShift")], 1);
  assertEquals(s[styleChannel("post.dof.mode=stage")], 1);
  // Inactive branch: Storybook's tiltShift channels come from Diorama (branch defaults).
  assertEquals(s[styleChannel("post.dof.tiltShift.maxBlurPx")], 7);
  assertEquals(s[styleChannel("shading.bands.values.4")], 1);
  assertEquals(s[styleChannel("shading.bands.thresholds.2")], 1);
  assertEquals(d[styleChannel("shading.bands.values.0")], 1, "no bands: flat 1");
  // Absent optional values.
  assertEquals(d[styleChannel("lighting.back.intensity")], 0);
  assertEquals(d[styleChannel("materials.paper.sheen.amount")], 0);
  assertEquals(d[styleChannel("materials.gelWater.wrap")], dioramaPreset.shading.wrap);
  assertEquals(d[styleChannel("lighting.key.space=camera")], 1);
});

Deno.test("StyleColor channels resolve against the preset's own palette", () => {
  const s = encodeStyle(storybookPreset);
  const horizon = hexToOklab(storybookPreset.palette.horizon);
  const offset = styleChannel("post.grade.lift");
  for (let i = 0; i < 3; i++) assertAlmostEquals(s[offset + i], horizon[i], 1e-12);
});
