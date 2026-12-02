/** Preview palette: sRGB conversions and Palette Slots of the shipped Style Presets. */

import { assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import {
  hexToLinear,
  linearToSrgbByte,
  previewLightDirection,
  previewPalette,
  previewStylePreset,
} from "./preview_palette.ts";

Deno.test("hex colors round-trip through linear RGB to the same sRGB bytes", () => {
  for (const hex of ["#000000", "#FFFFFF", "#EFE0C8", "#3B3552", "#76C255"]) {
    const bytes = hexToLinear(hex).map(linearToSrgbByte);
    const back = `#${bytes.map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    assertEquals(back.toUpperCase(), hex);
  }
  assertAlmostEquals(hexToLinear("#808080")[0], 0.2158605, 1e-6);
  assertEquals(linearToSrgbByte(-1), 0);
  assertEquals(linearToSrgbByte(2), 255);
});

Deno.test("the palette resolves slots of the preset, background warm-paper, unknown slots as ink", () => {
  const palette = previewPalette(dioramaPreset);
  assertEquals(palette.background, hexToLinear(dioramaPreset.palette.slots["warm-paper"]));
  assertEquals(palette.color("canopy"), hexToLinear(dioramaPreset.palette.slots.canopy));
  assertEquals(palette.color("no-such-slot"), palette.ink);
  assertNotEquals(
    previewPalette(storybookPreset).color("canopy"),
    palette.color("canopy"),
    "the storybook palette differs",
  );
  assertEquals(previewStylePreset("storybook"), storybookPreset);
  assertEquals(previewStylePreset("diorama"), dioramaPreset);
});

Deno.test("the key light points up at the preset's elevation", () => {
  const light = previewLightDirection(dioramaPreset, 45);
  assertAlmostEquals(Math.hypot(light.x, light.y, light.z), 1, 1e-12);
  const elevation = (dioramaPreset.lighting.key.elevationDeg * Math.PI) / 180;
  assertAlmostEquals(light.y, Math.sin(elevation), 1e-12);
});
