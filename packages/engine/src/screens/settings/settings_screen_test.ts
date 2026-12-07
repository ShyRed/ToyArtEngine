/**
 * Exit criterion of M16 §23.1 (UI-15, invariant 8): every control of the default settings Screen
 * applies immediately and persists per device and Account. Headless on the UI test document, each
 * control is changed (keyboard and gamepad through the menu Actions, pointer through clicks) and
 * the test checks, in order: the settings store value, the applied target (fake renderer, audio and
 * captions; the Game's own input Bindings, haptics, Glyphs, style layers, UI Theme and
 * localization), the device storage (memory storage, written at the end of the Frame) and the
 * Account upload (the fake `AccountSettingsApi` after the debounce).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { ActionName } from "@toyart/input";
import type { FakeUiElement } from "../../../../ui/src/testing/fake_dom.ts";
import type { SettingsDocument } from "../../settings/settings_format.ts";
import {
  canonical,
  createSettingsScreenTest,
  type SettingsScreenTest,
} from "./settings_screen_test_kit.ts";

/** What one change must reach. */
interface Expected {
  /** Reads the changed field from the store value. */
  readonly stored: (settings: Readonly<SettingsDocument>) => unknown;
  readonly value: unknown;
  /** Reads the applied target. */
  readonly applied: () => unknown;
  /** Default: `value`. */
  readonly appliedValue?: unknown;
}

/** After a change: store, applied target, device storage and Account upload all carry it. */
function settled(test: SettingsScreenTest, what: string, expected: Expected): void {
  test.frame();
  assertEquals(expected.stored(test.store.value), expected.value, `${what}: store value`);
  assertEquals(
    expected.applied(),
    "appliedValue" in expected ? expected.appliedValue : expected.value,
    `${what}: applied target`,
  );
  assertEquals(test.storage.get(test.store.key), canonical(test), `${what}: device storage`);
  assertEquals(test.pendingUploads(), 1, `${what}: one debounced upload waits`);
  assertEquals(test.runUpload(), canonical(test), `${what}: Account upload`);
}

/** Presses a menu Action for one Frame (keyboard arrows, D-pad and stick share this path). */
function press(test: SettingsScreenTest, action: ActionName): void {
  test.game.input.press(action);
  test.frame();
  test.game.input.release(action);
  test.frame();
}

/** Focuses the focus group item of a control (slider, stepper or switch). */
function focus(control: FakeUiElement): FakeUiElement {
  const item = control.querySelector("[data-toy-focusable]") ?? control;
  item.focus();
  return item;
}

/** Clicks a stepper's next (+1) or previous (-1) arrow. */
function step(control: FakeUiElement, delta: 1 | -1): void {
  control.querySelector(delta > 0 ? ".toy-stepper__next" : ".toy-stepper__previous")!.click();
}

/** Waits for promise callbacks (rebinding capture). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

Deno.test("Graphics: Quality and resolution scale apply, persist and upload", () => {
  using test = createSettingsScreenTest();
  const root = test.root();
  assertEquals(root.querySelectorAll('[role="tab"]').length, 5);
  assertEquals(root.querySelector('[role="tabpanel"]')!.getAttribute("data-toy-tab"), "graphics");
  const quality = test.control("engine.settings.quality");
  assertEquals(quality.querySelector("output")!.textContent, "High", "the renderer's Quality");
  step(quality, -1); // pointer
  settled(test, "quality", {
    stored: (s) => s.quality,
    value: "medium",
    applied: () => [test.renderer.quality, test.renderer.autoQuality],
    appliedValue: ["medium", false],
  });
  focus(quality);
  press(test, "menuLeft");
  press(test, "menuLeft"); // keyboard / gamepad: medium -> low -> auto (one debounced upload)
  settled(test, "quality auto", {
    stored: (s) => s.quality,
    value: "auto",
    applied: () => test.renderer.autoQuality,
    appliedValue: true,
  });

  const scale = test.control("engine.settings.resolutionScale");
  focus(scale);
  press(test, "menuLeft");
  settled(test, "resolution scale", {
    stored: (s) => s.graphics.resolutionScale,
    value: 0.95,
    applied: () => test.renderer.resolutionScale,
  });
  scale.querySelector('[role="slider"]')!.dispatch("keydown", { key: "Home" });
  settled(test, "resolution scale minimum", {
    stored: (s) => s.graphics.resolutionScale,
    value: 0.5,
    applied: () => test.renderer.resolutionScale,
  });
  assertEquals(scale.querySelector("output")!.textContent, "50%");
});

Deno.test("Audio: every Bus slider and mono apply, persist and upload", () => {
  using test = createSettingsScreenTest();
  test.openTab("audio");
  const buses = ["master", "music", "sfx", "ui", "ambience", "voice"] as const;
  for (const bus of buses) {
    const before = test.store.value.audio.volumes[bus];
    focus(test.control(`engine.settings.bus.${bus}`));
    press(test, "menuLeft");
    const volume = Math.round((before - 0.05) * 100) / 100;
    settled(test, `${bus} volume`, {
      stored: (s) => s.audio.volumes[bus],
      value: volume,
      applied: () => test.audio.last?.volumes[bus],
    });
  }
  const mono = test.control("engine.settings.mono");
  assertEquals(mono.getAttribute("role"), "switch");
  mono.click();
  settled(test, "mono", {
    stored: (s) => s.audio.mono,
    value: true,
    applied: () => test.audio.last?.mono,
  });
  assertEquals(mono.getAttribute("aria-checked"), "true");
});

Deno.test("Controls: preset, rebind (capture, cancel, conflict), reset, Glyphs and haptics", async () => {
  using test = createSettingsScreenTest();
  test.openTab("controls");
  const bindings = test.game.input.bindings;
  step(test.control("engine.settings.bindingPreset"), 1);
  settled(test, "binding preset", {
    stored: (s) => s.input.preset,
    value: "keyboardLeftHand",
    applied: () => bindings.preset,
  });

  const row = test.root().querySelector('.toy-rebind[data-toy-target="jump"]')!;
  const status = test.root().querySelector(".toy-rebind__status")!;
  row.querySelector("button")!.click();
  assertEquals(
    status.textContent,
    "Press a key or button, or click the highlighted cell for a mouse button",
  );
  test.keyboard.dispatch("keydown", { code: "KeyK" });
  await settle();
  test.keyboard.dispatch("keyup", { code: "KeyK" });
  settled(test, "rebind jump", {
    stored: (s) => s.input.bindings.jump?.includes("KeyK"),
    value: true,
    applied: () => bindings.glyphControl("jump", "keyboardMouse"),
    appliedValue: "KeyK",
  });
  assertEquals(row.querySelector('[data-toy-device="keyboardMouse"]')!.textContent, "K");

  row.querySelector("button")!.click();
  test.keyboard.dispatch("keydown", { code: "Escape" });
  await settle();
  test.keyboard.dispatch("keyup", { code: "Escape" });
  test.frame();
  assertEquals(
    [bindings.glyphControl("jump", "keyboardMouse"), status.textContent],
    ["KeyK", ""],
    "Escape cancels",
  );
  assertEquals(test.pendingUploads(), 0, "nothing changed, nothing uploaded");

  row.querySelector("button")!.click();
  test.keyboard.dispatch("keydown", { code: "KeyE" }); // interact's key
  await settle();
  test.keyboard.dispatch("keyup", { code: "KeyE" });
  test.frame();
  assertEquals(
    bindings.glyphControl("jump", "keyboardMouse"),
    "KeyK",
    "a conflict changes nothing",
  );
  assert(status.textContent.includes("Interact"), status.textContent);
  assertEquals(test.pendingUploads(), 0);

  test.root().querySelector('[data-toy-text="engine.settings.resetBindings"]')!.click();
  settled(test, "reset all", {
    stored: (s) => [s.input.bindings, s.input.preset],
    value: [{}, "default"],
    applied: () => [bindings.of("jump")[0], bindings.preset],
    appliedValue: [bindings.defaults("jump")[0], "default"],
  });

  step(test.control("engine.settings.glyphStyle"), 1);
  settled(test, "Glyph style", {
    stored: (s) => s.input.gamepadGlyphs,
    value: "numbered",
    applied: () => test.game.ui.glyphs.gamepadStyle,
  });
  focus(test.control("engine.settings.haptics"));
  press(test, "menuLeft");
  settled(test, "haptics", {
    stored: (s) => s.input.hapticsIntensity,
    value: 0.95,
    applied: () => test.game.haptics.intensity,
  });
});

Deno.test("Controls: a mouse button binds by a click on the row's keyboard-and-mouse cell", async () => {
  using test = createSettingsScreenTest();
  test.openTab("controls");
  const bindings = test.game.input.bindings;
  const row = test.root().querySelector('.toy-rebind[data-toy-target="jump"]')!;
  const cell = row.querySelector('[data-toy-device="keyboardMouse"]')!;
  row.querySelector("button")!.click();
  assert(cell.hasAttribute("data-toy-capturing"), "the cell to click is marked");
  const event = cell.dispatch("pointerdown", { pointerType: "mouse", button: 2, pointerId: 1 });
  assert(event.defaultPrevented);
  await settle();
  test.frame();
  assertEquals(bindings.glyphControl("jump", "keyboardMouse"), "Mouse.Right");
  assertEquals(cell.hasAttribute("data-toy-capturing"), false);
});

Deno.test("Accessibility: every control applies, persists and uploads", () => {
  using test = createSettingsScreenTest();
  test.openTab("accessibility");
  const ui = test.game.ui;
  step(test.control("engine.settings.reduceMotion"), 1);
  settled(test, "reduce motion", {
    stored: (s) => s.accessibility.reduceMotion,
    value: "on",
    applied: () => test.game.style.layers().some((layer) => layer.id === "reduceMotion"),
    appliedValue: true,
  });
  test.control("engine.settings.readableFont").click();
  settled(test, "readable font", {
    stored: (s) => s.accessibility.readableFont,
    value: true,
    applied: () => ui.theme.readableFont,
  });
  focus(test.control("engine.settings.cameraShake"));
  press(test, "menuLeft");
  settled(test, "camera shake", {
    stored: (s) => s.accessibility.cameraShake,
    value: 0.95,
    applied: () => test.renderer.shakeScale,
  });
  test.control("engine.settings.subtitles").click();
  settled(test, "subtitles", {
    stored: (s) => s.accessibility.subtitles,
    value: false,
    applied: () => test.captions.subtitles?.speech,
  });
  test.control("engine.settings.captions").click();
  settled(test, "captions", {
    stored: (s) => s.accessibility.captions,
    value: true,
    applied: () => test.captions.subtitles?.sounds,
  });
  step(test.control("engine.settings.subtitleSize"), 1);
  settled(test, "subtitle size", {
    stored: (s) => s.accessibility.subtitleSize,
    value: "large",
    applied: () => test.captions.subtitles?.size,
  });
  focus(test.control("engine.settings.subtitleBackground"));
  press(test, "menuLeft");
  settled(test, "subtitle background", {
    stored: (s) => s.accessibility.subtitleBackground,
    value: 0.55,
    applied: () => test.captions.subtitles?.background,
  });
  test.control("engine.settings.soundCues").click();
  settled(test, "sound cues", {
    stored: (s) => s.accessibility.soundCues,
    value: true,
    applied: () => test.captions.soundCues,
  });
  step(test.control("engine.settings.theme"), 1);
  settled(test, "UI Theme", {
    stored: (s) => s.theme,
    value: "diorama",
    applied: () => ui.theme.source,
  });
});

Deno.test("Language: a locale and Follow the browser apply, persist and upload", () => {
  using test = createSettingsScreenTest();
  test.openTab("language");
  const localization = test.game.ui.localization;
  const language = test.control("engine.settings.language");
  assertEquals(language.querySelector("output")!.textContent, "Follow the browser");
  const index = localization.locales.indexOf("de");
  for (let i = 0; i <= index; i++) step(language, 1);
  settled(test, "locale", {
    stored: (s) => s.locale,
    value: "de",
    applied: () => [localization.requested, localization.followsBrowser],
    appliedValue: ["de", false],
  });
  assertEquals(
    test.root().querySelector('[role="tab"][data-toy-tab="language"]')!.textContent,
    "Sprache",
    "the Screen follows the new locale",
  );
  for (let i = index; i < localization.locales.length; i++) step(language, 1); // wraps
  settled(test, "follow the browser", {
    stored: (s) => s.locale,
    value: undefined,
    applied: () => localization.followsBrowser,
    appliedValue: true,
  });
});

Deno.test("the tab strip switches panels by keyboard and the panel is named by its tab", () => {
  using test = createSettingsScreenTest();
  const root = test.root();
  const panel = root.querySelector('[role="tabpanel"]')!;
  const graphics = root.querySelector('[role="tab"][data-toy-tab="graphics"]')!;
  assertEquals(test.document.activeElement, graphics, "focus starts on the selected tab");
  assertEquals(panel.getAttribute("aria-labelledby"), graphics.id);
  press(test, "menuRight");
  assertEquals(panel.getAttribute("data-toy-tab"), "audio");
  assertEquals(test.pendingUploads(), 0, "switching tabs changes no setting");
  press(test, "menuDown");
  const active = test.document.activeElement as FakeUiElement;
  assert(panel.contains(active), "menuDown enters the panel");
  assertEquals(active.getAttribute("role"), "slider");
});
