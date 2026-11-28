import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { storybookPreset } from "./presets/storybook.ts";
import { PALETTE_KEYS, resolveStyleColor } from "./style_color.ts";

const palette = dioramaPreset.palette;

Deno.test("resolveStyleColor: hex, then palette key, then slot", () => {
  assertEquals(resolveStyleColor(palette, "#123456"), "#123456");
  assertEquals(resolveStyleColor(palette, "horizon"), palette.horizon);
  assertEquals(resolveStyleColor(palette, "shadowTint"), palette.shadowTint);
  assertEquals(resolveStyleColor(palette, "rim"), "#EAF4FF");
});

Deno.test("resolveStyleColor: an unknown reference throws TAE4002", () => {
  const error = assertThrows(() => resolveStyleColor(palette, "no-such-slot"));
  assertEquals(isToyArtError(error) && error.code, "TAE4002");
});

Deno.test("shipped palettes: keys equal the slots of the same name", () => {
  const slotOf: Record<string, string> = {
    ink: "ink",
    shadowTint: "shadow-tint",
    aoTint: "ao-tint",
    sky: "sky",
    horizon: "horizon",
    bounce: "bounce",
  };
  for (const preset of [dioramaPreset, storybookPreset]) {
    for (const key of PALETTE_KEYS) {
      assertEquals(preset.palette[key], preset.palette.slots[slotOf[key]], `${preset.id} ${key}`);
    }
  }
});
