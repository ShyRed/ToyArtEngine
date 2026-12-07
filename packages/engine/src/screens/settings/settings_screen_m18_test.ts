/**
 * The M18 rows of the settings Screen (contract §14, §19.2 "default Screen tests for the new
 * rows"): every new row writes `game.settings.update`, takes effect at once, persists and uploads;
 * the conditional rows (Fullscreen, Hold to toggle, the touch rows) show only when their condition
 * holds; Game Speed is disabled with a hint while in a Room.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { ActionName } from "@toyart/input";
import type { FakeUiElement } from "../../../../ui/src/testing/fake_dom.ts";
import { JUMP_ASSIST } from "../../settings/apply_accessibility_settings.ts";
import type { SettingsDocument } from "../../settings/settings_format.ts";
import {
  canonical,
  createSettingsScreenTest,
  type SettingsScreenTest,
} from "./settings_screen_test_kit.ts";

/** After a change: store, applied target, device storage and Account upload carry it. */
function settled(
  test: SettingsScreenTest,
  what: string,
  stored: (settings: Readonly<SettingsDocument>) => unknown,
  value: unknown,
  applied: () => unknown,
  appliedValue: unknown = value,
): void {
  test.frame();
  assertEquals(stored(test.store.value), value, `${what}: store value`);
  assertEquals(applied(), appliedValue, `${what}: applied target`);
  assertEquals(test.storage.get(test.store.key), canonical(test), `${what}: device storage`);
  assertEquals(test.runUpload(), canonical(test), `${what}: Account upload`);
}

/** Focuses a control's focus group item and presses a menu Action for one Frame. */
function pressOn(test: SettingsScreenTest, control: FakeUiElement, action: ActionName): void {
  (control.querySelector("[data-toy-focusable]") ?? control).focus();
  test.game.input.press(action);
  test.frame();
  test.game.input.release(action);
  test.frame();
}

/** Clicks a stepper's next arrow. */
function stepNext(control: FakeUiElement): void {
  control.querySelector(".toy-stepper__next")!.click();
}

/** True when a control labelled `labelKey` is in the open panel. */
function shows(test: SettingsScreenTest, labelKey: string): boolean {
  return test.root().querySelector(`.toy-settings__panel [data-toy-text="${labelKey}"]`) !== null;
}

Deno.test("Graphics: Dynamic resolution and the frame rate cap apply, persist and upload", () => {
  using test = createSettingsScreenTest();
  assertEquals(shows(test, "engine.settings.fullscreen"), false, "no fullscreen capability");
  assertEquals(test.renderer.dynamicResolution.enabled, true, "the default applied at attach");
  test.control("engine.settings.dynamicResolution").click();
  settled(
    test,
    "dynamic resolution",
    (s) => s.graphics.dynamicResolution,
    false,
    () => test.renderer.dynamicResolution.enabled,
  );
  const cap = test.control("engine.settings.frameRateCap");
  assertEquals(cap.querySelector("output")!.textContent, "Automatic");
  stepNext(cap);
  stepNext(cap);
  settled(
    test,
    "frame rate cap",
    (s) => s.graphics.frameRateCap,
    "60",
    () => test.fake.frameRate.cap,
  );
});

Deno.test("Graphics: Fullscreen shows with the capability and asks the platform", () => {
  using test = createSettingsScreenTest({ fullscreen: true });
  const row = test.control("engine.settings.fullscreen");
  row.click();
  test.frame();
  assertEquals(test.fake.fullscreen.requests, 1);
  assertEquals(test.fake.fullscreen.active, true);
  row.click();
  test.frame();
  assertEquals(test.fake.fullscreen.active, false);
  assertEquals(test.pendingUploads(), 0, "fullscreen is not a setting");
});

Deno.test("Accessibility: the M18 rows apply, persist and upload", async () => {
  using test = createSettingsScreenTest();
  test.openTab("accessibility");
  const ui = test.game.ui;
  const textSize = test.control("engine.settings.textScale");
  pressOn(test, textSize, "menuRight");
  settled(test, "text size", (s) => s.accessibility.textScale, 1.25, () => ui.theme.textScale);
  assertEquals(textSize.querySelector("output")!.textContent, "125%");

  stepNext(test.control("engine.settings.colorVision"));
  await test.store.settled(); // the Player Colours switch with the lazy layer
  settled(
    test,
    "colour vision",
    (s) => s.accessibility.colorVision,
    "protanopia",
    () => ui.theme.colorVision,
  );
  await test.store.settled();
  assert(test.game.style.layers().some((layer) => layer.id === "colorVision.protanopia"));

  test.control("engine.settings.highContrast").click();
  settled(
    test,
    "high contrast",
    (s) => s.accessibility.highContrast,
    true,
    () => [ui.theme.highContrast, test.renderer.accessibility.outlineScale],
    [true, 2],
  );
  test.control("engine.settings.reduceFlashing").click();
  settled(
    test,
    "reduce flashing",
    (s) => s.accessibility.reduceFlashing,
    true,
    () => test.renderer.accessibility.flashIntensityScale,
    0.5,
  );
  assertEquals(shows(test, "engine.settings.holdToToggle"), false, "no toggleActions");

  pressOn(test, test.control("engine.settings.gameSpeed"), "menuLeft");
  settled(
    test,
    "game speed",
    (s) => s.accessibility.gameSpeed,
    0.9,
    () => test.game.time.assistScale,
  );
  test.control("engine.settings.jumpAssist").click();
  settled(
    test,
    "jump assist",
    (s) => s.accessibility.jumpAssist,
    true,
    () => test.game.physics.assists,
    JUMP_ASSIST,
  );
  test.control("engine.settings.aimAssist").click();
  settled(
    test,
    "aim assist",
    (s) => s.accessibility.aimAssist,
    true,
    () => test.fake.targetAssist.alwaysOn,
  );
});

Deno.test("Accessibility: Hold to toggle shows only when the Game names toggleActions", () => {
  using test = createSettingsScreenTest({ toggleActions: ["sprint"] });
  test.openTab("accessibility");
  test.control("engine.settings.holdToToggle").click();
  test.frame();
  assertEquals(test.store.value.accessibility.holdToToggle, true);
});

Deno.test("Accessibility: Game speed is disabled with a hint in a Room", () => {
  using test = createSettingsScreenTest();
  test.setRoom("connected");
  test.openTab("accessibility");
  const row = test.control("engine.settings.gameSpeed");
  const slider = row.querySelector('[role="slider"]')!;
  assertEquals(slider.getAttribute("aria-disabled"), "true");
  const hint = row.querySelector('[data-toy-text="engine.settings.gameSpeed.onlineHint"]')!;
  assertEquals(hint.hasAttribute("hidden"), false);
  assertEquals(slider.getAttribute("aria-describedby"), hint.id);
  assertEquals(
    test.game.ui.localization.t("engine.settings.gameSpeed.onlineHint"),
    "Game speed is available only when playing offline.",
  );
  pressOn(test, row, "menuLeft");
  assertEquals(test.store.value.accessibility.gameSpeed, 1, "the slider ignores input");

  test.setRoom("offline");
  test.frame();
  assertEquals(slider.getAttribute("aria-disabled"), "false");
  assertEquals(hint.hasAttribute("hidden"), true);
});

Deno.test("Controls: the touch rows show only while Touch Controls are on screen", () => {
  using hidden = createSettingsScreenTest({ touchLayoutScreen: true });
  hidden.openTab("controls");
  assertEquals(shows(hidden, "engine.settings.touchMirror"), false);
  assertEquals(shows(hidden, "engine.settings.customizeTouch"), false);
});

Deno.test("Controls: Customise, Mirror, Size and Opacity write input.touchLayout", () => {
  using test = createSettingsScreenTest({ touchShown: true, touchLayoutScreen: true });
  test.openTab("controls");
  const layout = (s: Readonly<SettingsDocument>) => s.input.touchLayout;
  test.control("engine.settings.touchMirror").click();
  settled(test, "mirror", (s) => layout(s).mirrored, true, () => true);
  const size = test.control("engine.settings.touchSize");
  size.querySelector('[role="slider"]')!.dispatch("keydown", { key: "End" });
  settled(test, "size", (s) => layout(s).scale, 1.5, () => true, true);
  assertEquals(size.querySelector("output")!.textContent, "150%");
  const opacity = test.control("engine.settings.touchOpacity");
  opacity.querySelector('[role="slider"]')!.dispatch("keydown", { key: "Home" });
  settled(test, "opacity", (s) => layout(s).opacity, 0.2, () => true, true);

  const customize = test.root().querySelector(
    '.toy-settings__panel [data-toy-text="engine.settings.customizeTouch"]',
  )!;
  customize.click();
  test.frame();
  assertEquals(test.fake.touchLayoutMounts.count, 1, "opened the touch layout Screen");
});
