/**
 * Exit criterion 3 (M05 §19.2, INP-07, CORE-18) on real headless Games: rebinding `jump` through
 * `input.bindings` persists across a "reload" (a second Game on the same memory storage), and a
 * locale switch persists the same way; the write happens in `engine.settingsSave` at the end of
 * the Frame.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame } from "../create_game.ts";
import type { HeadlessGame } from "../game.ts";
import type { SettingsStoreInternal } from "./settings_store.ts";
import { memorySettingsStorage } from "./settings_storage.ts";

const KEY = "toyart.game.settings";

/** A headless Game on `storage` whose settings store is attached (idempotent if createGame did). */
function gameOn(storage: ReturnType<typeof memorySettingsStorage>): HeadlessGame {
  const game = createGame({ headless: true, settings: { storage } });
  (game.settings as SettingsStoreInternal).attach({
    ui: game.ui,
    input: game.input,
    haptics: game.haptics,
    style: game.style,
  });
  return game;
}

Deno.test("rebinding jump persists across a reload (memory storage shared by two Games)", () => {
  const storage = memorySettingsStorage();
  const first = gameOn(storage);
  try {
    first.input.bindings.rebind("jump", "KeyK");
    assertEquals(first.settings.value.input.bindings.jump?.[0], "KeyK");
    assertEquals(storage.get(KEY), null, "nothing is written before the Frame ends");
    first.step(0); // one Frame without Ticks (no physics needed)
    assertEquals(JSON.parse(storage.get(KEY)!).input.bindings.jump[0], "KeyK");
  } finally {
    first.stop();
  }
  const second = gameOn(storage);
  try {
    assertEquals(second.input.bindings.of("jump")[0], "KeyK");
  } finally {
    second.stop();
  }
});

Deno.test("a locale switch persists across a reload", () => {
  const storage = memorySettingsStorage();
  const first = gameOn(storage);
  try {
    first.ui.localization.setLocale("de");
    first.step(0); // one Frame without Ticks (no physics needed)
  } finally {
    first.stop();
  }
  const second = gameOn(storage);
  try {
    assertEquals(second.settings.value.locale, "de");
    assertEquals(second.ui.localization.requested, "de");
    assertEquals(second.ui.localization.followsBrowser, false);
  } finally {
    second.stop();
  }
});

Deno.test("the applied Binding Preset name survives a reload; a later rebind keeps storing it", () => {
  const storage = memorySettingsStorage();
  const first = gameOn(storage);
  try {
    first.input.bindings.applyPreset("keyboardLeftHand");
    first.step(0);
  } finally {
    first.stop();
  }
  const second = gameOn(storage);
  try {
    assertEquals(second.input.bindings.preset, "keyboardLeftHand");
    assertEquals(second.settings.value.input.preset, "keyboardLeftHand");
    second.input.bindings.rebind("jump", "KeyK");
    assertEquals(second.settings.value.input.preset, "keyboardLeftHand");
    second.settings.reset();
    assertEquals(second.input.bindings.preset, "default", "a settings reset loads the defaults");
  } finally {
    second.stop();
  }
});
