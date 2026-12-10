/**
 * Audio Feel v2 (STY-11, M14 contract §13; UI sound roles, M22 §15.3): the table values of both
 * shipped presets, how the new
 * fields blend (numbers lerp; `listener`, `musicStyle` and `sfx.roles` take the dominant preset)
 * and the role sound rule.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { SFX_ROLES } from "../sfx_roles.ts";
import { resolveStyleSpec } from "../style_spec.ts";
import { styleProblems } from "../validate_style_preset.ts";
import { dioramaPreset } from "./diorama.ts";
import { storybookPreset } from "./storybook.ts";

Deno.test("Audio Feel values of M14 §13, Diorama column", () => {
  const audio = dioramaPreset.audio;
  assertEquals(dioramaPreset.version, 4);
  assertEquals([audio.listener, audio.stereoWidth, audio.sfx.pitchSemitones], ["target", 1, 0]);
  assertEquals(audio.sfx.roles, {
    jump: "sfx.boing",
    land: "sfx.feltThump",
    footstep: "sfx.feltThump",
    pickup: "sfx.plink",
    bump: "sfx.bonk",
    hurt: "sfx.hurt",
    uiConfirm: "sfx.uiClick",
    uiHover: "sfx.uiTick",
    uiMove: "sfx.uiTick",
    uiBack: "sfx.plasticClick",
    uiOpen: "sfx.pop",
    uiClose: "sfx.whoosh",
  });
});

Deno.test("Audio Feel values of M14 §13, Storybook column", () => {
  const audio = storybookPreset.audio;
  assertEquals(storybookPreset.version, 4);
  assertEquals(
    [audio.listener, audio.stereoWidth, audio.sfx.pitchSemitones],
    ["cameraPlane", 0.5, 0],
  );
  assertEquals(audio.sfx.roles, {
    jump: "sfx.boing",
    land: "sfx.pop",
    footstep: "sfx.woodClack",
    pickup: "sfx.plink",
    bump: "sfx.bonk",
    hurt: "sfx.hurt",
    uiConfirm: "sfx.uiClick",
    uiHover: "sfx.uiTick",
    uiMove: "sfx.uiTick",
    uiBack: "sfx.plasticClick",
    uiOpen: "sfx.pop",
    uiClose: "sfx.whoosh",
  });
});

Deno.test("every SFX role has a sound in both presets, in contract order", () => {
  assertEquals(SFX_ROLES, [
    "jump",
    "land",
    "footstep",
    "pickup",
    "bump",
    "hurt",
    "uiConfirm",
    "uiHover",
    "uiMove",
    "uiBack",
    "uiOpen",
    "uiClose",
  ]);
  for (const preset of [dioramaPreset, storybookPreset]) {
    assertEquals(Object.keys(preset.audio.sfx.roles).sort(), [...SFX_ROLES].sort());
  }
});

Deno.test("blending: stereoWidth and pitch lerp; listener, musicStyle and roles follow the dominant preset", () => {
  const mostlyDiorama = resolveStyleSpec({ blend: { diorama: 0.75, storybook: 0.25 } }).audio;
  assertAlmostEquals(mostlyDiorama.stereoWidth, 0.875, 1e-9);
  assertEquals(mostlyDiorama.listener, "target");
  assertEquals(mostlyDiorama.musicStyle, dioramaPreset.audio.musicStyle);
  assertEquals(mostlyDiorama.sfx.roles.land, "sfx.feltThump");

  const mostlyStorybook = resolveStyleSpec({ blend: { diorama: 0.25, storybook: 0.75 } }).audio;
  assertAlmostEquals(mostlyStorybook.stereoWidth, 0.625, 1e-9);
  assertEquals(mostlyStorybook.listener, "cameraPlane");
  assertEquals(mostlyStorybook.musicStyle, storybookPreset.audio.musicStyle);
  assertEquals(mostlyStorybook.sfx.roles.footstep, "sfx.woodClack");
  assertEquals(mostlyStorybook.sfx.pitchSemitones, 0);
});

Deno.test("an override changes one role and keeps the others", () => {
  const audio = resolveStyleSpec({
    blend: { diorama: 1 },
    overrides: [{ audio: { sfx: { roles: { jump: "audio.spring" }, pitchSemitones: 3 } } }],
  }).audio;
  assertEquals(audio.sfx.pitchSemitones, 3);
  assertEquals(audio.sfx.roles.jump, "audio.spring");
  assertEquals(audio.sfx.roles.land, "sfx.feltThump");
});

Deno.test("a role must name an SFX Preset or an audio Asset", () => {
  const preset = structuredClone(dioramaPreset) as unknown as {
    audio: { sfx: { roles: Record<string, string> } };
  };
  preset.audio.sfx.roles.jump = "feel.land";
  preset.audio.sfx.roles.hurt = "boing";
  const paths = styleProblems(preset).map((problem) => problem.path);
  assertEquals(paths, ["audio.sfx.roles.jump", "audio.sfx.roles.hurt"]);
  assertEquals(styleProblems(structuredClone(dioramaPreset)), []);
});

Deno.test("pitchSemitones stays within -12..12 and stereoWidth within 0..1", () => {
  const preset = structuredClone(dioramaPreset) as unknown as {
    audio: { stereoWidth: number; sfx: { pitchSemitones: number } };
  };
  preset.audio.stereoWidth = 1.5;
  preset.audio.sfx.pitchSemitones = -13;
  const paths = styleProblems(preset).map((problem) => problem.path);
  assert(paths.includes("audio.stereoWidth"), String(paths));
  assert(paths.includes("audio.sfx.pitchSemitones"), String(paths));
});
