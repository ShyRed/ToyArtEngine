import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { validateStylePreset } from "../validate_style_preset.ts";
import { MOOD_SECTIONS, moodProblems } from "./lighting_mood.ts";

function withMoods(mood: string, moods: Record<string, unknown>): Record<string, unknown> {
  return { ...structuredClone(dioramaPreset), mood, moods };
}

function codeOf(run: () => unknown): string | undefined {
  const error = assertThrows(run);
  return isToyArtError(error) ? error.code : undefined;
}

Deno.test("MOOD_SECTIONS lists the light-related sections only", () => {
  assertEquals(MOOD_SECTIONS, [
    "lighting",
    "sky",
    "fog",
    "shafts",
    "post.grade",
    "post.bloom",
    "palette.sky",
    "palette.horizon",
    "palette.bounce",
    "palette.shadowTint",
    "palette.aoTint",
  ]);
});

Deno.test("the shipped presets have three Moods each and the first is active", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    const ids = Object.keys(preset.moods);
    assertEquals(ids.length, 3);
    assertEquals(preset.mood, ids[0]);
    assertEquals(moodProblems(preset as unknown as Record<string, unknown>), []);
  }
  assertEquals(Object.keys(dioramaPreset.moods), [
    "warm-afternoon",
    "misty-morning",
    "bright-noon",
  ]);
  assertEquals(Object.keys(storybookPreset.moods), [
    "soft-daylight",
    "golden-backlight",
    "bright-noon",
  ]);
});

Deno.test("the default Mood keeps the M20 look: it overrides nothing", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    const { doc: _doc, ...sections } = preset.moods[preset.mood]!;
    assertEquals(sections, {});
  }
});

Deno.test("a Mood touching another section fails with TAE4015", () => {
  const camera = withMoods("a", { a: { camera: { fovDeg: 30 } } });
  assertEquals(codeOf(() => validateStylePreset(camera)), "TAE4015");
  const post = withMoods("a", { a: { post: { vignette: { intensity: 1 } } } });
  assertEquals(codeOf(() => validateStylePreset(post)), "TAE4015");
  const slots = withMoods("a", { a: { palette: { slots: {} } } });
  assertEquals(codeOf(() => validateStylePreset(slots)), "TAE4015");
});

Deno.test("an active mood that is not a key of moods, or no moods, fails with TAE4015", () => {
  assertEquals(codeOf(() => validateStylePreset(withMoods("b", { a: {} }))), "TAE4015");
  assertEquals(codeOf(() => validateStylePreset(withMoods("a", {}))), "TAE4015");
});

Deno.test("a Mood with allowed sections validates; bad values inside fail the schema", () => {
  const ok = withMoods("a", {
    a: { lighting: { key: { elevationDeg: 20 } }, post: { grade: { saturation: 1.1 } } },
  });
  assertEquals(validateStylePreset(ok).mood, "a");
  const bad = withMoods("a", { a: { lighting: { key: { elevationDeg: 200 } } } });
  assertEquals(codeOf(() => validateStylePreset(bad)), "TAE4001");
});
