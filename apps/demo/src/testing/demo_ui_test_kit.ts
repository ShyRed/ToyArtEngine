/**
 * Helpers for the demo's headless UI tests: a demo Game with the UI Plugin on a fake document (so
 * the engine attaches the whole Overlay and Screens, focus and localized text work as on the
 * page), the title Screen pushed before `start()` as `main.ts` does, and small readers for what a
 * Player would see.
 *
 * Menu input is injected as Actions (`menuDown`, `menuConfirm`, `pause`, ...), which is what the
 * keyboard, the D-pad and the left stick produce; `step` runs the Frame whose `input` phase
 * navigates.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { type ActionName, captureLogs, createGame, type HeadlessGame } from "@toyart/engine";
import { demoProject } from "../../toyart.project.ts";
import { createDemoUiPlugin, type DemoUiOptions } from "../ui/demo_ui_plugin.ts";
import { titleScreen } from "../ui/title_screen.ts";
import { FakeDocument, type FakeElement } from "./fake_document.ts";

/** A started demo Game with its fake document. */
export interface DemoUi {
  readonly game: HeadlessGame;
  readonly document: FakeDocument;
}

/** Options of {@link startDemoUi}. */
export interface DemoUiTestOptions extends DemoUiOptions {
  /** Push the title Screen before start(), as the page does. Default true. */
  readonly title?: boolean;
}

/**
 * Starts the demo on the Tabletop with the UI Plugin and a fake document. The caller stops it.
 *
 * Fails the test when start-up logged a warning or an error, except a missing string for a key
 * the loaded String Tables do have: with a fake document the Overlay exists from `createGame` on,
 * so text mounted by Plugins is first looked up before `start()` loads the tables (on the page the
 * Overlay attaches after the load).
 */
export async function startDemoUi(options: DemoUiTestOptions = {}): Promise<DemoUi> {
  const logs = captureLogs();
  const document = new FakeDocument();
  const game = createGame({
    headless: true,
    project: demoProject,
    plugins: [createDemoUiPlugin({ currentQuality: options.currentQuality })],
    ui: { document },
  });
  try {
    if (options.title !== false) game.ui.screens.push(titleScreen);
    await game.start();
    game.step(1); // one Frame: the first flush writes the localized text
  } finally {
    logs.dispose();
  }
  const problems = logs.records.filter((record) =>
    (record.level === "warn" || record.level === "error") && !earlyLookup(game, record.message)
  ).map((record) => `${record.code ?? record.level}: ${record.message}`);
  assertEquals(problems, [], "start-up logged no warning or error");
  return { game, document };
}

/** True for a TAE9502 "missing string" message whose key the loaded String Tables have. */
function earlyLookup(game: HeadlessGame, message: string): boolean {
  const key = /has the key "([^"]+)"/.exec(message)?.[1];
  return key !== undefined && game.ui.localization.has(key);
}

/** Presses and releases `action` (one Frame held, one Frame released). */
export function tap(game: HeadlessGame, action: ActionName): void {
  game.input.press(action);
  game.step(1);
  game.input.release(action);
  game.step(1);
}

/** Taps `action` `count` times. */
export function tapTimes(game: HeadlessGame, action: ActionName, count: number): void {
  for (let i = 0; i < count; i++) tap(game, action);
}

/** The root element of the open Screen `name`; fails the test when it is not mounted. */
export function screenRoot(document: FakeDocument, name: string): FakeElement {
  const root = document.querySelectorAll(`[data-toy-screen="${name}"]`)[0];
  assert(root !== undefined, `Screen ${name} is mounted`);
  return root;
}

/** The element with `id`; fails the test when it is missing. */
export function byId(document: FakeDocument, id: string): FakeElement {
  const element = document.querySelectorAll(`#${id}`)[0];
  assert(element !== undefined, `#${id} exists`);
  return element;
}

/** What the focused item says: a button's text, a Choice Stepper's label key. */
export function focusedItem(document: FakeDocument): string {
  const focused = document.activeElement;
  if (focused === null) return "(nothing)";
  const stepper = focused.closest(".toy-stepper");
  if (stepper !== null) {
    return stepper.querySelector(".toy-text")?.getAttribute("data-toy-text") ?? "";
  }
  return focused.textContent;
}

/** The value a Choice Stepper inside `root` shows, found by its label key. */
export function stepperValue(root: FakeElement, labelKey: string): string {
  for (const stepper of root.querySelectorAll(".toy-stepper")) {
    if (stepper.querySelector(`[data-toy-text="${labelKey}"]`) !== null) {
      return stepper.querySelector(".toy-stepper__value")?.textContent ?? "";
    }
  }
  throw new Error(`no Choice Stepper labelled ${labelKey}`);
}
