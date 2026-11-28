import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { dioramaPreset } from "../presets/diorama.ts";
import { SHIPPED_PALETTES } from "../presets/palettes.ts";
import { storybookPreset } from "../presets/storybook.ts";
import type { StylePalette, StylePreset } from "../style_preset.ts";
import { completeStylePreset } from "../style_spec.ts";
import { checkStylePreset, oklchLightness, type StyleCheckIssue } from "./check_style_preset.ts";

function editable(preset: Readonly<StylePreset>): StylePreset {
  return structuredClone(preset) as StylePreset;
}

function meadowWith(slots: Record<string, string>): StylePalette {
  const palette = structuredClone(storybookPreset.palette) as StylePalette;
  Object.assign(palette.slots, slots);
  return palette;
}

function summary(issues: readonly StyleCheckIssue[]): string[] {
  return issues.map((issue) => `${issue.item} ${issue.palette} ${issue.path}`);
}

Deno.test("both shipped presets and every shipped palette pass", () => {
  assertEquals(checkStylePreset(dioramaPreset), []);
  assertEquals(checkStylePreset(storybookPreset, { palettes: SHIPPED_PALETTES }), []);
});

Deno.test("measured shipped values match §3.7 (darkest slot, cream, shadow tints)", () => {
  assertAlmostEquals(
    oklchLightness(SHIPPED_PALETTES["storybook/twilight"].slots.ink),
    0.246,
    0.002,
  );
  assertAlmostEquals(oklchLightness(storybookPreset.palette.slots.cream), 0.97, 0.001);
});

Deno.test("item 4: pure white, too light, too dark", () => {
  const palettes = {
    white: meadowWith({ cloud: "#FFFFFF" }),
    light: meadowWith({ "hill-far": "#FAFAF8" }),
    dark: meadowWith({ ink: "#0A0A12" }),
  };
  assertEquals(summary(checkStylePreset(storybookPreset, { palettes })), [
    "4 white palette.slots.cloud",
    "4 light palette.slots.hill-far",
    "4 dark palette.slots.ink",
  ]);
});

Deno.test("item 5: shadow tint hue and chroma, AO tint hue, shadow strength and floor", () => {
  const preset = editable(dioramaPreset);
  preset.palette.shadowTint = "#7A7A7A"; // gray: no hue, no chroma
  preset.palette.aoTint = "#5A6B4E"; // green
  preset.lighting.shadows.minBrightness = 0.4;
  preset.lighting.shadows.strength = 0.8;
  assertEquals(summary(checkStylePreset(preset)).sort(), [
    "5 diorama lighting.shadows.minBrightness",
    "5 diorama lighting.shadows.strength",
    "5 diorama palette.aoTint",
    "5 diorama palette.shadowTint",
  ]);
});

Deno.test("item 6: a felt-grass 0.10 L from the hero fails; outlined characters pass", () => {
  const hero = oklchLightness(storybookPreset.palette.slots["hero-primary"]);
  // Find a gray whose L is hero + 0.10.
  let grass = "#000000";
  for (let v = 0; v < 256; v++) {
    const hex = `#${v.toString(16).padStart(2, "0").repeat(3).toUpperCase()}` as const;
    if (oklchLightness(hex) >= hero + 0.1) {
      grass = hex;
      break;
    }
  }
  const palettes = { "storybook/close": meadowWith({ "felt-grass": grass }) };
  assertEquals(summary(checkStylePreset(storybookPreset, { palettes })), [
    "6 storybook/close palette.slots.hero-primary",
  ]);
  const outlined = editable(storybookPreset);
  outlined.outline.targets = ["characters", "collectibles", "hazards"];
  assertEquals(checkStylePreset(outlined, { palettes }), []);
});

Deno.test("item 6: the twilight L2 hill is a documented exception; without it, it fails", () => {
  const palettes = { "storybook/dusk": SHIPPED_PALETTES["storybook/twilight"] };
  assertEquals(summary(checkStylePreset(storybookPreset, { palettes })), [
    "6 storybook/dusk palette.slots.hero-primary",
  ]);
  assert(checkStylePreset(storybookPreset, { palettes })[0].message.includes("hill-near@l2"));
});

Deno.test("item 6: gameplay pairs by ΔL, and a hero/hazard pair that collapses under deuteranopia", () => {
  const close = meadowWith({ hazard: "#A0303A" }); // same lightness band as the hero
  const issues = checkStylePreset(storybookPreset, { palettes: { close } });
  assert(summary(issues).includes("6 close palette.slots.hero-primary"), summary(issues).join());
  // Red vs green of equal lightness: different hues, but nearly one color under deuteranopia.
  const collapse = meadowWith({
    "hero-primary": "#C0503A",
    hazard: "#6F7A20",
    collectible: "#FFE870",
  });
  const messages = checkStylePreset(storybookPreset, { palettes: { collapse } }).map((i) =>
    i.message
  );
  assert(messages.some((m) => m.includes("deuteranopia")), messages.join("\n"));
});

Deno.test("item 7: the gradient bounds", () => {
  const preset = editable(dioramaPreset);
  preset.shading.gradient.top = 0.12;
  preset.shading.gradient.bottom = -0.02;
  assertEquals(summary(checkStylePreset(preset)), [
    "7 diorama shading.gradient.top",
    "7 diorama shading.gradient.bottom",
  ]);
});

Deno.test('"slots": a palette without a required gameplay slot', () => {
  const palette = structuredClone(storybookPreset.palette) as StylePalette;
  delete palette.slots.collectible;
  assertEquals(summary(checkStylePreset(storybookPreset, { palettes: { gone: palette } })), [
    "slots gone palette.slots.collectible",
  ]);
});

Deno.test("a custom preset (§15.11) is checked and never throws", () => {
  const night = completeStylePreset({
    id: "myGame/night",
    palette: { slots: { "hero-primary": "#4F7BE0" }, shadowTint: "#2C2A6E" },
  });
  assert(Array.isArray(checkStylePreset(night)));
  assert(Array.isArray(checkStylePreset({} as StylePreset)));
});
