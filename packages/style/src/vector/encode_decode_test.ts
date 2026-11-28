import { assertAlmostEquals, assertEquals } from "@std/assert";
import { dioramaPreset } from "../presets/diorama.ts";
import { SHIPPED_PALETTES } from "../presets/palettes.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { resolveStyle } from "../resolve_style.ts";
import type { StylePreset } from "../style_preset.ts";
import { resolveStyleSpec } from "../style_spec.ts";
import { decodeStyle } from "./decode_style.ts";
import { encodeStyle } from "./encode_style.ts";
import { hexToOklab, oklabToHex } from "./oklab.ts";
import { meanPalette, paletteEntries, PaletteSlotIndex } from "./palette_vector.ts";
import { styleChannel } from "./style_layout.ts";

function roundTrip(preset: Readonly<StylePreset>): StylePreset {
  const index = new PaletteSlotIndex();
  const palette = meanPalette([paletteEntries(preset.palette.slots, index)], [1], index.size);
  return decodeStyle(encodeStyle(preset), preset, palette, index.names);
}

Deno.test("a single preset decodes deepEqual to its source (both shipped presets)", () => {
  assertEquals(roundTrip(dioramaPreset), dioramaPreset);
  assertEquals(roundTrip(storybookPreset), storybookPreset);
  assertEquals(resolveStyleSpec("diorama"), dioramaPreset);
  assertEquals(resolveStyleSpec({ blend: { storybook: 3 } }), storybookPreset);
});

Deno.test("every shipped hex round-trips through OKLab exactly", () => {
  for (const palette of Object.values(SHIPPED_PALETTES)) {
    for (const hex of Object.values(palette.slots)) {
      const [l, a, b] = hexToOklab(hex);
      assertEquals(oklabToHex(l, a, b), hex.toUpperCase());
    }
  }
});

Deno.test('a microDetail recipe of "none" encodes as strength 0; the graph never changes', () => {
  const none = resolveStyle("diorama", [{
    id: "flat-felt",
    materials: { felt: { microDetail: { recipe: "none", scale: 0.002, strength: 1 } } },
  }]);
  const strength = styleChannel("materials.felt.microDetail.strength");
  assertEquals(encodeStyle(none)[strength], 0);
  assertEquals(roundTrip(none).materials.felt.microDetail?.strength, 1, "authored strength kept");
  // A blend between a preset with the recipe and one without is a uniform lerp of strength.
  const withDetail = encodeStyle(dioramaPreset)[strength];
  const blend = resolveStyleSpec({ blend: { diorama: 0.5, storybook: 0.5 } });
  assertAlmostEquals(
    blend.materials.felt.microDetail?.strength ?? -1,
    (withDetail + encodeStyle(storybookPreset)[strength]) / 2,
    1e-12,
  );
});

Deno.test("decode keeps StyleColor references, writes blended hex colors", () => {
  const blend = resolveStyleSpec({ blend: { diorama: 0.5, storybook: 0.5 } });
  assertEquals(blend.rim.color, "rim");
  assertEquals(blend.post.grade.lift, "horizon"); // Storybook (the later key) names a palette key
  const key = hexToOklab(dioramaPreset.lighting.key.color);
  const other = hexToOklab(storybookPreset.lighting.key.color);
  assertEquals(
    blend.lighting.key.color,
    oklabToHex((key[0] + other[0]) / 2, (key[1] + other[1]) / 2, (key[2] + other[2]) / 2),
  );
  assertAlmostEquals(blend.lighting.key.intensity, (2.2 + 2.6) / 2, 1e-12);
  // The palette is the union of both presets' slots.
  assertEquals(blend.palette.slots.canopy, dioramaPreset.palette.slots.canopy);
  assertEquals(blend.palette.slots["sky-top"], storybookPreset.palette.slots["sky-top"]);
});
