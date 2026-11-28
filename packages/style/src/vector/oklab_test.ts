import { assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import {
  hexToOklab,
  linearToSrgb,
  oklabToHex,
  oklabToLinearSrgb,
  srgb8ToOklab,
  srgbToLinear,
} from "./oklab.ts";

Deno.test("white and black have the reference OKLab values", () => {
  const white = hexToOklab("#FFFFFF");
  assertAlmostEquals(white[0], 1, 1e-6);
  assertAlmostEquals(white[1], 0, 1e-6);
  assertAlmostEquals(white[2], 0, 1e-6);
  assertEquals(Array.from(hexToOklab("#000000")), [0, 0, 0]);
});

Deno.test("a reference color matches the published OKLab value", () => {
  // sRGB #FF0000: OKLab (0.62796, 0.22486, 0.12585)
  const red = hexToOklab("#FF0000");
  assertAlmostEquals(red[0], 0.62796, 1e-4);
  assertAlmostEquals(red[1], 0.22486, 1e-4);
  assertAlmostEquals(red[2], 0.12585, 1e-4);
});

Deno.test("hex -> OKLab -> hex round-trips every slot of both presets exactly", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    for (const hex of Object.values(preset.palette.slots)) {
      const lab = hexToOklab(hex);
      assertEquals(oklabToHex(lab[0], lab[1], lab[2]), hex.toUpperCase());
    }
  }
});

Deno.test("writes into a caller array at an offset without touching the rest", () => {
  const out = [9, 9, 9, 9, 9];
  srgb8ToOklab(255, 255, 255, out, 1);
  assertEquals(out[0], 9);
  assertEquals(out[4], 9);
  assertAlmostEquals(out[1], 1, 1e-6);
  const rgb = new Float64Array(3);
  oklabToLinearSrgb(out[1], out[2], out[3], rgb);
  assertAlmostEquals(rgb[0], 1, 1e-6);
});

Deno.test("sRGB transfer functions invert each other", () => {
  for (const value of [0, 0.002, 0.04, 0.2, 0.5, 1]) {
    assertAlmostEquals(linearToSrgb(srgbToLinear(value)), value, 1e-12);
  }
});

Deno.test("hexToOklab rejects anything but #RRGGBB", () => {
  assertThrows(() => hexToOklab("#FFF"));
});
