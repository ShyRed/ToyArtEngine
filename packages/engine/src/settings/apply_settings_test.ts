/**
 * Applying Local Settings and writing back (M05 contract §13.2, invariant I11): every field reaches
 * its target, a stale value (unknown Style Preset, unknown Binding Preset, stale Binding overrides,
 * a failing setter) falls back to its default with TAE9020 and the store is corrected, quality
 * follows URL > stored choice > the Game's option, reduced motion folds the media query, only
 * changed fields are re-applied, and Binding and locale changes made by the Game are written back.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { DEFAULT_SETTINGS } from "./settings_format.ts";
import { createSettingsStore, type SettingsStoreInternal } from "./settings_store.ts";
import { fakeTarget, type FakeTargetOptions, recordingStorage } from "./settings_test_kit.ts";

const KEY = "toyart.test.settings";

/** A store over `stored` (a patch of the defaults; null = nothing stored), attached to a fake. */
function attached(
  stored: Record<string, unknown> | null,
  options: FakeTargetOptions = {},
) {
  const storage = recordingStorage(
    stored === null ? {} : { [KEY]: JSON.stringify({ ...DEFAULT_SETTINGS, ...stored }) },
  );
  const logs = captureLogs();
  const store: SettingsStoreInternal = createSettingsStore({ storage, key: KEY });
  const fake = fakeTarget(options);
  store.attach(fake.target);
  return {
    store,
    fake,
    storage,
    codes: () => logs.records.map((record) => record.code ?? record.message),
    messages: () => logs.records.map((record) => record.message),
    [Symbol.dispose]() {
      store.dispose();
      logs.dispose();
    },
  };
}

Deno.test("attach applies every field to its target", () => {
  using game = attached({
    locale: "de",
    theme: "storybook",
    quality: "low",
    input: {
      bindings: { jump: ["KeyK", "Gamepad.South"] },
      preset: "default",
      gamepadGlyphs: "numbered",
      hapticsIntensity: 0.4,
    },
    accessibility: { reduceMotion: "on", readableFont: true, cameraShake: 0.5 },
  });
  const { state, bindings, calls } = game.fake;
  assertEquals(state.locale, "de");
  assertEquals(state.theme, "storybook");
  assertEquals(state.quality, "low");
  assertEquals(state.autoQuality, false);
  assertEquals(bindings.get("jump"), ["KeyK", "Gamepad.South"]);
  assertEquals(state.gamepadStyle, "numbered");
  assertEquals(state.intensity, 0.4);
  assertEquals(state.reduceMotion, true);
  assertEquals(state.layerPushed, true);
  assertEquals(state.readableFont, true);
  assertEquals(state.shakeScale, 0.5);
  assert(calls.includes("push:reduceMotion"));
  assertEquals(game.codes(), []);
  game.store.flushToStorage();
  assertEquals(game.storage.writes, [], "an untouched document is not rewritten");
});

Deno.test("an unknown Style Preset in theme: style, TAE9020, the store corrected on the next save", () => {
  using game = attached({ theme: "felt" });
  assertEquals(game.fake.state.theme, "style");
  assertEquals(game.codes(), ["TAE9020"]);
  assert(game.messages()[0].includes("theme"));
  assertEquals(game.store.value.theme, "style");
  game.store.flushToStorage();
  assertEquals(JSON.parse(game.storage.values.get(KEY)!).theme, "style");
});

Deno.test("an unknown input.preset is recorded as default (TAE9020); Game presets are known", () => {
  using unknown = attached({ input: { ...DEFAULT_SETTINGS.input, preset: "oneHand" } });
  assertEquals(unknown.store.value.input.preset, "default");
  assertEquals(unknown.codes(), ["TAE9020"]);
  using shipped = attached({ input: { ...DEFAULT_SETTINGS.input, preset: "keyboardLeftHand" } });
  assertEquals(shipped.store.value.input.preset, "keyboardLeftHand");
  using custom = attached(
    { input: { ...DEFAULT_SETTINGS.input, preset: "oneHand" } },
    { presets: ["oneHand"] },
  );
  assertEquals(custom.store.value.input.preset, "oneHand");
  assertEquals(shipped.codes().concat(custom.codes()), []);
});

Deno.test("unknown Action names and wrong-dimension Bindings are dropped; the rest applies", () => {
  using game = attached({
    input: {
      ...DEFAULT_SETTINGS.input,
      bindings: { jumpp: ["KeyJ"], dash: ["2d:KeyI/KeyK/KeyJ/KeyL"], jump: ["KeyK"] },
    },
  });
  assertEquals(game.fake.bindings.get("jump"), ["KeyK"]);
  assertEquals(game.fake.bindings.get("dash"), ["ShiftLeft", "Gamepad.East"]);
  assertEquals(game.store.value.input.bindings, { jump: ["KeyK"] });
});

Deno.test("quality: an untouched document leaves the Game's choice (high, autoQuality off)", () => {
  using game = attached(null);
  assertEquals(game.fake.state.quality, "high");
  assertEquals(game.fake.state.autoQuality, false);
  assertEquals(game.fake.calls.filter((call) => call.startsWith("setQuality")), []);
});

Deno.test("quality: stored choice over the Game's option, URL over both, auto, and null restores", () => {
  using stored = attached({ quality: "medium" });
  assertEquals(stored.fake.state.quality, "medium");
  stored.store.update({ quality: "auto" });
  assertEquals(stored.fake.state.autoQuality, true);
  stored.store.update({ quality: null });
  assertEquals(stored.fake.state.autoQuality, false, "back to the Game's option");
  assertEquals(stored.fake.state.quality, "high");

  using url = attached({ quality: "low" }, { qualityFromUrl: true });
  assertEquals(url.fake.state.quality, "high", "?quality= wins at load");
  assertEquals(url.store.value.quality, "low", "and the stored choice is kept");
  url.store.update({ quality: "medium" });
  assertEquals(url.fake.state.quality, "medium", "a new Player choice applies");

  using headless = attached({
    quality: "low",
    accessibility: { ...DEFAULT_SETTINGS.accessibility, cameraShake: 0 },
  }, {
    renderer: false,
  });
  assertEquals(headless.codes(), []);
});

Deno.test("reduceMotion: system follows the media query and its change; off releases the layer", () => {
  using game = attached(null);
  const { state, query } = game.fake;
  assertEquals(state.reduceMotion, false);
  query.set(true);
  assertEquals([state.reduceMotion, state.layerPushed], [true, true]);
  game.store.update({ accessibility: { reduceMotion: "off" } });
  assertEquals([state.reduceMotion, state.layerPushed], [false, false]);
  query.set(false);
  query.set(true);
  assertEquals(state.reduceMotion, false, "the query is ignored while the setting is off");
  game.store.update({ accessibility: { reduceMotion: "on" } });
  assertEquals(game.fake.calls.filter((call) => call === "push:reduceMotion").length, 2);
});

Deno.test("reduceMotion: a layer pushed by someone else is not pushed twice", () => {
  const fake = fakeTarget();
  fake.state.layerPushed = true;
  const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
  store.update({ accessibility: { reduceMotion: "on" } });
  store.attach(fake.target);
  assertEquals(fake.calls.filter((call) => call.startsWith("push:")), []);
  assertEquals(fake.state.reduceMotion, true);
  store.dispose();
});

Deno.test("only changed fields are re-applied (a theme change does not reload Bindings)", () => {
  using game = attached(null);
  const before = game.fake.calls.filter((call) => call === "bindings.load").length;
  game.store.update({ theme: "diorama" });
  game.store.update({ accessibility: { readableFont: true } });
  assertEquals(game.fake.calls.filter((call) => call === "bindings.load").length, before);
  game.store.update({ input: { bindings: { jump: ["KeyK"] } } });
  assertEquals(game.fake.calls.filter((call) => call === "bindings.load").length, before + 1);
  assertEquals(game.fake.bindings.get("jump"), ["KeyK"]);
});

Deno.test("a failing field falls back alone (TAE9020) while the others apply", () => {
  using game = attached(
    { theme: "storybook", input: { ...DEFAULT_SETTINGS.input, hapticsIntensity: 0.5 } },
    { brokenHaptics: true },
  );
  assertEquals(game.codes(), ["TAE9020"]);
  assertEquals(game.fake.state.theme, "storybook");
  assertEquals(game.store.value.input.hapticsIntensity, 1);
});

Deno.test("write-back: Binding changes made through input.bindings update the store", () => {
  using game = attached(null);
  const control = game.fake.target.input.bindings as unknown as {
    rebind(target: string, binding: string): void;
    applyPreset(name: string): void;
  };
  control.rebind("jump", "KeyK");
  assertEquals(game.store.value.input.bindings, { jump: ["KeyK", "Gamepad.South"] });
  control.applyPreset("keyboardLeftHand");
  assertEquals(game.store.value.input.preset, "keyboardLeftHand");
  game.store.flushToStorage();
  assertEquals(game.storage.writes, [KEY], "one write for both changes");
});

Deno.test("write-back: setLocale(x) stores x, setLocale(null) removes it, sync catches silent changes", () => {
  using game = attached(null);
  game.fake.target.ui.localization.setLocale("de");
  assertEquals(game.store.value.locale, "de");
  game.fake.target.ui.localization.setLocale(null);
  assertEquals("locale" in game.store.value, false);
  game.fake.setLocaleSilently("de");
  game.store.flushToStorage();
  assertEquals(game.store.value.locale, "de");
  assertEquals(JSON.parse(game.storage.values.get(KEY)!).locale, "de");
});

Deno.test("applying stored settings writes nothing back by itself", () => {
  using game = attached({
    locale: "de",
    input: { ...DEFAULT_SETTINGS.input, bindings: { jump: ["KeyK"] } },
  });
  assertEquals(game.store.version, 0);
  game.store.flushToStorage();
  assertEquals(game.storage.writes, []);
});
