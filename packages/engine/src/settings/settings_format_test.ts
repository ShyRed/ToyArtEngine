/**
 * The `settings` Data Document v1 (CORE-18, M05 contract §13.1): the defaults (no `locale`, no
 * `quality`) are valid and round-trip through canonical JSON, the contract's stored example loads,
 * and out-of-range values are problems.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { formatDocument, loadDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import { DEFAULT_SETTINGS, settingsFormat } from "./settings_format.ts";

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

Deno.test("settings are never an Asset: no assetType, a nominal suffix", () => {
  assertEquals(settingsFormat.assetType, undefined);
  assertEquals(settingsFormat.fileSuffix, ".settings.json");
});
