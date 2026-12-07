/**
 * Reading stored settings with the M14 `audio` unit (contract §15, M05 §13.2): missing Buses and
 * keys fill from the defaults, a bad audio value resets only the audio unit, v1 text migrates, and
 * `settings.update` merges `audio.volumes` Bus by Bus.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { DEFAULT_SETTINGS } from "./settings_format.ts";
import { readSettingsText, SETTINGS_UNITS } from "./settings_read.ts";
import { createSettingsStore, memorySettingsStorage } from "./settings_store.ts";

const stored = (patch: Record<string, unknown>) =>
  JSON.stringify({ ...DEFAULT_SETTINGS, ...patch });

Deno.test("audio and graphics are their own units, after accessibility", () => {
  assertEquals(SETTINGS_UNITS.slice(-4), ["accessibility", "audio", "graphics", "game"]);
});

Deno.test("a stored audio section with missing Buses and keys is completed from the defaults", () => {
  const result = readSettingsText(stored({ audio: { volumes: { music: 0.25 } } }));
  assertEquals(result.rejected, null);
  assertEquals(result.document.audio, {
    volumes: { ...DEFAULT_SETTINGS.audio.volumes, music: 0.25 },
    mono: false,
  });
});

Deno.test("a bad audio value resets only the audio unit", () => {
  const result = readSettingsText(stored({
    theme: "storybook",
    audio: { volumes: { ...DEFAULT_SETTINGS.audio.volumes, sfx: 3 }, mono: true },
  }));
  assertEquals(result.rejected, "invalid");
  assertEquals(result.resetUnits, ["audio"]);
  assertEquals(result.document.audio, DEFAULT_SETTINGS.audio);
  assertEquals(result.document.theme, "storybook", "other units are kept");
});

Deno.test("v1 text migrates to v2 without a rejection", () => {
  const { audio: _audio, ...v2 } = DEFAULT_SETTINGS;
  const {
    subtitles: _s,
    captions: _c,
    subtitleSize: _z,
    subtitleBackground: _b,
    soundCues: _q,
    ...a
  } = DEFAULT_SETTINGS.accessibility;
  const result = readSettingsText(JSON.stringify({ ...v2, formatVersion: 1, accessibility: a }));
  assertEquals(result.rejected, null);
  assertEquals(result.document, DEFAULT_SETTINGS);
});

Deno.test("settings.update merges audio.volumes Bus by Bus and keeps mono", () => {
  const store = createSettingsStore({ storage: memorySettingsStorage(), key: "toyart.t.settings" });
  try {
    store.update({ audio: { mono: true } });
    store.update({ audio: { volumes: { voice: 0.5 } } });
    assertEquals(store.value.audio, {
      volumes: { ...DEFAULT_SETTINGS.audio.volumes, voice: 0.5 },
      mono: true,
    });
  } finally {
    store.dispose();
  }
});
