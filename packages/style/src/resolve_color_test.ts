import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { resolveColor } from "./resolve_color.ts";
import { resolveStyle } from "./resolve_style.ts";

Deno.test("a palette slot id resolves to its hex", () => {
  assertEquals(resolveColor(dioramaPreset, "felt-grass"), "#76C255");
  assertEquals(resolveColor(dioramaPreset, "hero-primary"), "#3E6FD0");
  assertEquals(resolveColor(dioramaPreset, "sky"), "#CFE4FF");
});

Deno.test("a #RRGGBB color passes through unchanged", () => {
  assertEquals(resolveColor(dioramaPreset, "#123ABC"), "#123ABC");
  assertEquals(resolveColor(dioramaPreset, "#abcdef"), "#abcdef");
});

Deno.test("slots added by an override resolve", () => {
  const style = resolveStyle("diorama", [{ palette: { slots: { "neon-pink": "#FF00AA" } } }]);
  assertEquals(resolveColor(style, "neon-pink"), "#FF00AA");
});

Deno.test("an unknown slot throws TAE4002 with a did-you-mean hint", () => {
  const error = assertThrows(() => resolveColor(dioramaPreset, "felt-gras"));
  assert(isToyArtError(error, "TAE4002"), String(error));
  assertEquals(
    error.message,
    'TAE4002 Unknown palette slot: Palette slot "felt-gras" in Style Preset "diorama".\n' +
      'Why: The active palette has no slot with this id. Did you mean "felt-grass"?\n' +
      "Fix: Use a slot id from style.preset.palette.slots, a #RRGGBB color, or add the slot with styleOverrides.\n" +
      "Docs: docs/errors.md#tae4002",
  );
  assertEquals(error.details, { slot: "felt-gras", preset: "diorama", candidates: ["felt-grass"] });
});

Deno.test("short hex, prototype keys and names without candidates throw TAE4002", () => {
  for (const color of ["#FFF", "toString", "__proto__", "zzzzzzzzzz"]) {
    const error = assertThrows(() => resolveColor(dioramaPreset, color));
    assert(isToyArtError(error, "TAE4002"), `${color}: ${error}`);
  }
});
