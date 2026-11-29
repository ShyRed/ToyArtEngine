/**
 * The title Screen (`demo.title`): the Game's name, Play, the Language stepper and a "Press Enter to
 * start" line whose Glyph follows the Active Device (a tap hint replaces it on touch).
 *
 * `main.ts` pushes it before `game.start()`: the push takes the `menu` Binding Context and holds
 * Ticks at once, and the Screen appears when `start()` resolves, with the loaded Tabletop frozen
 * behind it (the static splash in `index.html` covers the wait). Play closes it and Ticks run.
 * `dismissible: false`: Escape and gamepad Start do nothing here, so the title cannot be skipped by
 * the pause key.
 *
 * @module
 */

import { defineScreen, type UiElement, type UiRuntime } from "@toyart/engine";
import { languageStepper } from "./language_stepper.ts";
import { menuButton, menuList, textElement } from "./menu_elements.ts";

/** Name of the title Screen (the Tick Hold reads "ui.screen:demo.title"). */
export const TITLE_SCREEN = "demo.title";

/** The title Screen definition. */
export const titleScreen = defineScreen({
  name: TITLE_SCREEN,
  doc: "Title screen: Play, language, and how to start on the Player's device.",
  holdTicks: true,
  dismissible: false,
  mount(host) {
    const ui = host.ui;
    const title = textElement(ui, "h1", "toy-heading demo-title", "title.name");
    title.setAttribute("data-toy-screen-title", "");

    const play = menuButton(ui, "title.play", () => host.close(), "toy-button toy-button--primary");
    play.id = "demo-play";
    const language = languageStepper(ui);
    const menu = menuList(ui, [play, language.element]);

    // "Press <Glyph> to start": the engine puts a <toy-glyph action="menuConfirm"> where the
    // message says {glyph}. One line per device kind; the base CSS shows the one for the Active
    // Device. Touch Players have no menuConfirm Binding, so they read "Tap Play" instead.
    const keyboardHint = startHint(ui, "toy-hint--keyboard");
    const gamepadHint = startHint(ui, "toy-hint--gamepad");
    const touchHint = textElement(ui, "p", "toy-text toy-hint--touch", "title.tapToStart");

    host.element.append(title, menu, keyboardHint, gamepadHint, touchHint);
    host.focusGroup(menu); // Play is the first item, so it has focus
    // Bound Values made through host.ui (the stepper's) are disposed with the Screen.
  },
});

/** The start line for one device kind. */
function startHint(ui: UiRuntime, deviceClass: string): UiElement {
  const hint = textElement(ui, "p", `toy-text ${deviceClass}`, "title.pressToStart");
  hint.setAttribute("data-toy-glyph-glyph", "menuConfirm");
  return hint;
}
