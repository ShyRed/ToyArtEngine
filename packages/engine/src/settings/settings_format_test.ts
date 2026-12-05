/**
 * The `settings` Data Document (CORE-18, M05 contract §13.1; v2 in M14 §15): the defaults (no `locale`, no
 * `quality`) are valid and round-trip through canonical JSON, the contract's stored example loads,
 * and out-of-range values are problems.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { formatDocument, loadDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import { DEFAULT_SETTINGS, SETTINGS_BUS_NAMES, settingsFormat } from "./settings_format.ts";

const load = (raw: unknown) => loadDocument(settingsFormat, raw, { registry: null });

Deno.test("the defaults are valid without locale and quality and round-trip canonically", () => {
  const text = formatDocument(DEFAULT_SETTINGS as never);
  const loaded = load(text);
  assertEquals(loaded, DEFAULT_SETTINGS);
  assertEquals("locale" in loaded || "quality" in loaded, false);
  assertEquals(formatDocument(loaded as never), text);
});

Deno.test("the contract's stored example loads", () => {
  const example = {
    type: "settings",
    formatVersion: 1,
    accessibility: { cameraShake: 0.5, readableFont: false, reduceMotion: "system" },
    game: { "demo.tutorialSeen": "true" },
    input: {
      bindings: { jump: ["KeyK", "Gamepad.South", "Touch.ButtonA"] },
      gamepadGlyphs: "numbered",
      hapticsIntensity: 0.8,
      preset: "default",
    },
    locale: "de",
    theme: "style",
  };
  assertEquals(load(example).input.hapticsIntensity, 0.8);
  assertEquals(load({ ...example, locale: "de-AT", quality: "auto" }).quality, "auto");
});

Deno.test("out-of-range values, bad locales and bad game keys are problems", () => {
  const bad = [
    { input: { ...DEFAULT_SETTINGS.input, hapticsIntensity: 1.2 } },
    { accessibility: { ...DEFAULT_SETTINGS.accessibility, cameraShake: -1 } },
    { locale: "German" },
    { quality: "ultra" },
    { game: { "Not A Key": "x" } },
  ];
  for (const patch of bad) {
    const error = assertThrows(() => load({ ...DEFAULT_SETTINGS, ...patch }));
    assertEquals(isToyArtError(error) && error.code, "TAE7201", JSON.stringify(patch));
  }
});

Deno.test("v2 defaults: Bus volumes 1 (music 0.8), no mono, subtitles on, captions and cues off", () => {
  assertEquals(DEFAULT_SETTINGS.formatVersion, 2);
  assertEquals(DEFAULT_SETTINGS.audio, {
    volumes: { master: 1, music: 0.8, sfx: 1, ui: 1, ambience: 1, voice: 1 },
    mono: false,
  });
  assertEquals(Object.keys(DEFAULT_SETTINGS.audio.volumes), [...SETTINGS_BUS_NAMES]);
  const { subtitles, captions, subtitleSize, subtitleBackground, soundCues } =
    DEFAULT_SETTINGS.accessibility;
  assertEquals(
    [subtitles, captions, subtitleSize, subtitleBackground, soundCues],
    [true, false, "medium", 0.6, false],
  );
});

Deno.test("the v1 fixture migrates to v2: v1 values kept, the new fields at their defaults", async () => {
  const text = await Deno.readTextFile(
    new URL("../../testdata/settings_v1.settings.json", import.meta.url),
  );
  assertEquals(JSON.parse(text).formatVersion, 1);
  const loaded = load(text);
  assertEquals(loaded.formatVersion, 2);
  assertEquals(loaded.locale, "de");
  assertEquals(loaded.input.bindings, { jump: ["KeyK", "Gamepad.South"] });
  assertEquals(loaded.accessibility, {
    ...DEFAULT_SETTINGS.accessibility,
    reduceMotion: "on",
    readableFont: true,
    cameraShake: 0.5,
  });
  assertEquals(loaded.audio, DEFAULT_SETTINGS.audio);
  assertEquals(loaded.game, { "demo.tutorialSeen": "true" });
});

Deno.test("out-of-range volumes and plate opacity, unknown Buses and sizes are problems", () => {
  const bad = [
    {
      audio: { ...DEFAULT_SETTINGS.audio, volumes: { ...DEFAULT_SETTINGS.audio.volumes, sfx: 2 } },
    },
    { audio: { ...DEFAULT_SETTINGS.audio, volumes: { ...DEFAULT_SETTINGS.audio.volumes, x: 1 } } },
    { accessibility: { ...DEFAULT_SETTINGS.accessibility, subtitleBackground: 1.5 } },
    { accessibility: { ...DEFAULT_SETTINGS.accessibility, subtitleSize: "huge" } },
  ];
  for (const patch of bad) {
    const error = assertThrows(() => load({ ...DEFAULT_SETTINGS, ...patch }));
    assertEquals(isToyArtError(error) && error.code, "TAE7201", JSON.stringify(patch));
  }
});

Deno.test("settings are never an Asset: no assetType, a nominal suffix", () => {
  assertEquals(settingsFormat.assetType, undefined);
  assertEquals(settingsFormat.fileSuffix, ".settings.json");
});
