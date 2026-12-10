/**
 * Style Preset v4 (M22 contract §15.3): a v3 `stylePreset` document migrates to v4 with the UI
 * sound roles added at their engine defaults and every other value kept; the step is pure and
 * keeps roles already there; both shipped presets list every SFX role.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { defineDocumentFormat, type DocumentFormat, loadDocument } from "@toyart/assets";
import { dioramaPreset } from "./presets/diorama.ts";
import { storybookPreset } from "./presets/storybook.ts";
import { SFX_ROLES } from "./sfx_roles.ts";
import { type StylePresetDocument, stylePresetDocumentFormat } from "./style_preset_document.ts";
import { UI_SOUND_ROLE_DEFAULTS, upgradeStylePresetV3 } from "./style_preset_migrations.ts";

const format: DocumentFormat<StylePresetDocument> = defineDocumentFormat<StylePresetDocument>(
  stylePresetDocumentFormat,
);

const V3_FIXTURE = new URL("../testdata/stylepreset_v3.stylepreset.json", import.meta.url);

Deno.test("a v3 stylePreset document migrates to v4 with the UI sound roles at their defaults", async () => {
  const raw = JSON.parse(await Deno.readTextFile(V3_FIXTURE));
  assertEquals([raw.formatVersion, raw.preset.version], [3, 3]);
  const loaded = loadDocument(format, raw, { registry: null });
  const preset = loaded.preset;
  assertEquals([loaded.formatVersion, preset.version], [4, 4]);
  assertEquals(preset.audio.sfx.roles, {
    ...raw.preset.audio.sfx.roles,
    uiMove: "sfx.uiTick",
    uiBack: "sfx.plasticClick",
    uiOpen: "sfx.pop",
    uiClose: "sfx.whoosh",
  });
  const { version: _v, audio: _a, ...rest } = preset;
  const { version: _rv, audio: _ra, ...rawRest } = raw.preset;
  assertEquals(rest, rawRest, "every other value is kept");
  assertEquals(preset.audio.sfx.pitchSemitones, raw.preset.audio.sfx.pitchSemitones);
});

Deno.test("the v3 -> v4 step is pure and keeps roles that are already there", () => {
  const preset = { version: 3, audio: { sfx: { roles: { uiBack: "sfx.bonk" } } } };
  const before = structuredClone(preset);
  const migrated = upgradeStylePresetV3(preset) as {
    version: number;
    audio: { sfx: { roles: Record<string, string> } };
  };
  assertEquals(preset, before, "input unchanged");
  assertEquals(migrated.version, 4);
  assertEquals(migrated.audio.sfx.roles, { ...UI_SOUND_ROLE_DEFAULTS, uiBack: "sfx.bonk" });
  assertEquals(upgradeStylePresetV3(42), 42);
});

Deno.test("both shipped presets name a sound for every SFX role", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    assertEquals(Object.keys(preset.audio.sfx.roles).sort(), [...SFX_ROLES].sort(), preset.id);
    assertEquals(preset.version, 4);
  }
});
