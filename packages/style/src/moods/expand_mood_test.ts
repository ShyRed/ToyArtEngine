import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import type { StyleOverride, StylePreset } from "../style_preset.ts";
import { expandMood } from "./expand_mood.ts";
import { resolveStyle } from "../resolve_style.ts";
import { styleTestSimulation } from "../style_test_simulation.ts";
import { styleChannel } from "../vector/style_layout.ts";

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

Deno.test("resolveStyle expands the base Mood and an override's Mood before merging", () => {
  const resolved = resolveStyle("diorama", [{ mood: "misty-morning" }, { fog: { near: 5 } }]);
  assertEquals(resolved.mood, "misty-morning");
  assertEquals(resolved.fog.color, "#C9D8C0");
  assertEquals(resolved.fog.near, 5, "a later override still wins");
  const error = assertThrows(() => resolveStyle("diorama", [{ mood: "golden-backlight" }]));
  assertEquals(isToyArtError(error) && error.code, "TAE4016");
});

Deno.test("a Level override with a Mood sets the resolved style and its mood string", () => {
  const { style } = styleTestSimulation({
    style: "storybook",
    overrides: [{ mood: "golden-backlight" }],
  });
  assertEquals(style.preset.mood, "golden-backlight");
  assertEquals(style.preset.lighting.key.azimuthDeg, 155);
  assertEquals(style.vector[styleChannel("lighting.key.azimuthDeg")], 155);
});

Deno.test("a Preset Blend takes an override's Mood from the heaviest preset that defines it", () => {
  const { style } = styleTestSimulation({
    style: { blend: { diorama: 0.3, storybook: 0.7 }, overrides: [{ mood: "bright-noon" }] },
  });
  const storybookNoon = storybookPreset.moods["bright-noon"].lighting!.key!.elevationDeg!;
  assertEquals(style.vector[styleChannel("lighting.key.elevationDeg")], storybookNoon);
});

Deno.test("TAE4016 for a pushed or registered layer naming an unknown Mood", () => {
  const { style } = styleTestSimulation();
  const pushed = assertThrows(() => style.push({ mood: "nightfall" }));
  assertEquals(isToyArtError(pushed) && pushed.code, "TAE4016");
  const registered = assertThrows(() =>
    style.registry.registerLayer("night", { mood: "nightfal" })
  );
  assertEquals(isToyArtError(registered) && registered.code, "TAE4016");
  style.registry.registerLayer("noon", { mood: "bright-noon" });
});
