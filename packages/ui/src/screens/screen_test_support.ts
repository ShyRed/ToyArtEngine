/**
 * Shared fixtures of the Screen and widget tests (tests only, not shipped API): a headless Game on
 * the fake document with small `en`/`de` String Tables, menu Action presses through injection
 * (which ignores Binding Contexts, M05 §8.3 rule 5), and DOM helpers for Screens built from buttons.
 *
 * @module
 */

import { setLogLevel } from "@toyart/core";
import type { ActionName } from "@toyart/input";
import type { FakeUiDocument, FakeUiElement } from "../testing/fake_dom.ts";
import { createTestUi, type TestUi, type TestUiOptions } from "../testing/ui_test_kit.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import type { ScreenHost } from "./define_screen.ts";

// The test Games step without start(), so physics reports TAE6001 (Rapier not loaded) on the first
// Tick, and time-based tests use 0.1 s Frames, which reach the catch-up limit (TAE1105); keep the
// UI tests' output readable.
setLogLevel("physics", "error");
setLogLevel("core", "error");

/** English test strings (engine keys the widgets use plus a few menu keys). */
export const TEST_STRINGS_EN: Readonly<Record<string, string>> = {
  "engine.pause": "Pause",
  "engine.dialog.yes": "Yes",
  "engine.dialog.no": "No",
  "engine.loading.title": "Loading",
  "engine.loading.progress": "{fraction, number, percent}",
  "engine.loading.done": "Loaded",
  "engine.hud.hearts": "{value} of {max} hearts",
  "engine.stepper.previous": "Previous",
  "engine.stepper.next": "Next",
  "menu.paused": "Paused",
  "menu.resume": "Resume",
  "menu.language": "Language",
  "menu.quit": "Quit?",
  "language.en": "English",
  "language.de": "Deutsch",
  "hud.parts": "{count, plural, one {# part} other {# parts}} of {max}",
  "hud.gears": "{count} gears",
  "hud.health": "Health",
  "hud.time": "Time",
  "goal.find": "Find {count} gears",
  "goal.exit": "Reach the exit",
  "toast.saved": "Saved",
  "speech.hello": "Hello {name}!",
};

/** German test strings (a subset; the rest falls back to English). */
export const TEST_STRINGS_DE: Readonly<Record<string, string>> = {
  "engine.dialog.yes": "Ja",
  "engine.dialog.no": "Nein",
  "menu.resume": "Weiter",
  "menu.language": "Sprache",
  "language.en": "English",
  "language.de": "Deutsch",
  "hud.parts": "{count, plural, one {# Teil} other {# Teile}} von {max}",
};

/** A headless Game on a fake document with the test String Tables added. */
export function createScreenTestUi(
  options: TestUiOptions = {},
): TestUi & { readonly document: FakeUiDocument } {
  const test = createTestUi(options);
  if (test.document === null) throw new Error("createScreenTestUi needs a document");
  addTestStrings(test.ui);
  return test as TestUi & { readonly document: FakeUiDocument };
}

/** Adds the `en` and `de` test String Tables. */
export function addTestStrings(ui: UiRuntime): void {
  ui.localization.addTable({
    type: "stringTable",
    formatVersion: 1,
    id: "data.strings-test-en",
    locale: "en",
    strings: TEST_STRINGS_EN,
  });
  ui.localization.addTable({
    type: "stringTable",
    formatVersion: 1,
    id: "data.strings-test-de",
    locale: "de",
    strings: TEST_STRINGS_DE,
  });
}

/** Presses `action` for one Frame (injection, Frame view `pressed`), then releases it. */
export function pressFor(test: TestUi, action: ActionName, frames = 1): void {
  test.game.input.press(action);
  for (let i = 0; i < frames; i++) test.game.step(1);
  test.game.input.release(action);
  test.game.step(1);
}

/** A `<button type="button">` with `id` and a click counter in `data-clicks`. */
export function testButton(document: FakeUiDocument, id: string): FakeUiElement {
  const button = document.createElement("button");
  button.setAttribute("type", "button");
  button.id = id;
  button.append(id);
  button.addEventListener("click", () => {
    const clicks = Number(button.getAttribute("data-clicks") ?? "0");
    button.setAttribute("data-clicks", String(clicks + 1));
  });
  return button;
}

/** A `<ul role="list">` of buttons with these ids, appended to the host; returns the list. */
export function buttonList(
  host: ScreenHost<unknown> | ScreenHost<void>,
  ids: readonly string[],
): FakeUiElement {
  const document = host.ui.document as FakeUiDocument;
  const list = document.createElement("ul");
  list.setAttribute("class", "toy-list");
  list.setAttribute("role", "list");
  for (const id of ids) {
    const item = document.createElement("li");
    item.append(testButton(document, id));
    list.append(item);
  }
  host.element.append(list);
  return list;
}

/** The id of the focused element ("" for none or an element without id). */
export function focusedId(document: FakeUiDocument): string {
  return document.activeElement?.id ?? "";
}

/** The Screen root `section[data-toy-screen=name]`, or null. */
export function screenRoot(document: FakeUiDocument, name: string): FakeUiElement | null {
  return document.querySelectorAll(`[data-toy-screen="${name}"]`)[0] ?? null;
}
