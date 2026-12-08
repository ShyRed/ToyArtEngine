import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import type { StyleOverride, StylePreset } from "../style_preset.ts";
import { expandMood } from "./expand_mood.ts";

Deno.test("expandMood of a preset with its default Mood is the preset itself", () => {
  assertEquals(expandMood(dioramaPreset), structuredClone(dioramaPreset) as StylePreset);
});

Deno.test("expandMood of a preset merges the active Mood over its values", () => {
  const misty = { ...structuredClone(dioramaPreset), mood: "misty-morning" } as StylePreset;
  const expanded = expandMood(misty);
  assertEquals(expanded.fog.color, "#C9D8C0");
  assertEquals(expanded.lighting.key.azimuthDeg, 130);
  assertEquals(expanded.lighting.key.space, dioramaPreset.lighting.key.space);
  assertEquals(misty.fog.color, dioramaPreset.fog.color, "input unchanged");
});

Deno.test("expandMood of an override takes the Mood from the first base preset that has it", () => {
  const override: StyleOverride = { mood: "golden-backlight", shafts: { strength: 0.5 } };
  const expanded = expandMood(override, [dioramaPreset, storybookPreset]);
  assertEquals(expanded.lighting?.key?.elevationDeg, 25);
  assertEquals(expanded.shafts?.strength, 0.5, "own fields win");
  assertEquals(expanded.mood, "golden-backlight");
  const plain: StyleOverride = { post: { grain: 1 } };
  assertEquals(expandMood(plain, []), plain);
});

Deno.test("expandMood of an override naming an unknown Mood throws TAE4016", () => {
  const error = assertThrows(() => expandMood({ mood: "nightfall" }, [dioramaPreset]));
  assertEquals(isToyArtError(error) && error.code, "TAE4016");
});
