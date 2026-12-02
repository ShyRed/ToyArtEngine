/**
 * Palette colors of generated meshes (§11.2): slots resolve against the Palette Vector, shade
 * scales OKLab lightness, an unknown slot renders the M03 fallback, and a palette change is
 * detected (recolor, never regenerate).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { createStylePlugin, hexToOklab } from "@toyart/style";
import { ColorResolver, MISSING_COLOR } from "../color_resolver.ts";
import { linearColorToOklab } from "../color_math.ts";
import { PaletteSlotTable, writeVertexColors } from "./palette_colors.ts";

function styleOf() {
  const sim = createSimulation({ plugins: [createStylePlugin({ style: "diorama" })] });
  const style = sim.world.resource("style");
  return { style, palette: Float64Array.from(style.paletteVector.values) };
}

function labOf(colors: Float32Array, vertex: number): Float64Array {
  const out = new Float64Array(3);
  linearColorToOklab(
    { r: colors[vertex * 3], g: colors[vertex * 3 + 1], b: colors[vertex * 3 + 2] },
    out,
  );
  return out;
}

Deno.test("palette colors: slot color with lightness × shade; unknown slots render magenta", () => {
  const { style, palette } = styleOf();
  const table = new PaletteSlotTable(["cream", "no-such-slot"], new ColorResolver());
  assert(table.refresh(style, palette), "the first refresh counts as a change");
  const colors = new Float32Array(9);
  writeVertexColors(
    Uint8Array.of(0, 0, 1),
    Float32Array.of(1, 0.8, 1),
    table.labs,
    colors,
    0,
    3,
  );
  const cream = hexToOklab(style.preset.palette.slots["cream"]);
  const plain = labOf(colors, 0);
  const shaded = labOf(colors, 1);
  assertAlmostEquals(plain[0], cream[0], 1e-4);
  assertAlmostEquals(shaded[0], cream[0] * 0.8, 1e-4);
  assertAlmostEquals(shaded[1], cream[1], 1e-4);
  const magenta = hexToOklab(MISSING_COLOR);
  assertAlmostEquals(labOf(colors, 2)[0], magenta[0], 1e-4);
});

Deno.test("palette colors: refresh reports a palette change only when a slot moved", () => {
  const { style, palette } = styleOf();
  const table = new PaletteSlotTable(["cream"], new ColorResolver());
  table.refresh(style, palette);
  assertEquals(table.refresh(style, palette), false, "same palette: no recolor");
  const index = style.paletteVector.indexOf("cream");
  palette[index * 3] += 0.05;
  assertEquals(table.refresh(style, palette), true, "cream lighter: recolor");
});

Deno.test("palette colors: writes only the requested slice", () => {
  const { style, palette } = styleOf();
  const table = new PaletteSlotTable(["cream"], new ColorResolver());
  table.refresh(style, palette);
  const colors = new Float32Array(6);
  writeVertexColors(new Uint8Array(2), Float32Array.of(1, 1), table.labs, colors, 1, 2);
  assertEquals([colors[0], colors[1], colors[2]], [0, 0, 0]);
  assert(colors[3] > 0);
});
