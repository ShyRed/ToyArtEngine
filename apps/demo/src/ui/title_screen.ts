/**
 * The title Screen (`demo.title`): the Game's name, Play, the Language stepper and a "Press Enter to
 * start" line whose Glyph follows the Active Device (a tap hint replaces it on touch).
 *
 * `main.ts` pushes it before `game.start()`: the push takes the `menu` Binding Context and holds
 * Ticks at once, and the Screen appears when `start()` resolves, over the loaded Tabletop. Play
 * closes it and Ticks run. `dismissible: false`: Escape and gamepad Start do nothing here, so the
 * title cannot be skipped by the pause key.
 *
 * Since M22 (§13.2, §17) it follows the Screens v2 title: the menu sits on a plate over the left of
 * the view (`toy-title`, styled by `index.html` with the UI tokens) and the Tabletop stays visible
 * behind it as a live backdrop, its camera slowly circling (`title_backdrop.ts`; a still Frame at
 * `low` Quality, a plain panel without a renderer). The page builds the Screen with
 * {@link createTitleScreen} and its renderer; headless tests use {@link titleScreen}.
 *
 * @module
 */

import {
  defineScreen,
  type ScreenDefinition,
  type UiElement,
  type UiRuntime,
} from "@toyart/engine";
import { languageStepper } from "./language_stepper.ts";
import { menuButton, menuList, textElement } from "./menu_elements.ts";
import { startTitleBackdrop, type TitleBackdropSource } from "./title_backdrop.ts";

/** Name of the title Screen (the Tick Hold reads "ui.screen:demo.title"). */
export const TITLE_SCREEN = "demo.title";

/** The title Screen whose backdrop renders through `source` (the page's renderer). */
export function createTitleScreen(source: TitleBackdropSource = {}): ScreenDefinition {
  return defineScreen({
    name: TITLE_SCREEN,
    doc:
      "Title screen: Play, language, and how to start on the Player's device, over the Tabletop.",
    holdTicks: true,
    dismissible: false,
    mount(host) {
      const ui = host.ui;
      const time = host.world.resource("time");
      const backdrop = startTitleBackdrop(
        source,
        ui.schedule,
        () => time.realDelta,
        () => ui.reduceMotion,
      );
      host.element.classList.add("toy-title", `toy-title--${backdrop.mode}`);

      const title = textElement(ui, "h1", "toy-heading demo-title", "title.name");
      title.setAttribute("data-toy-screen-title", "");

      const play = menuButton(
        ui,
        "title.play",
        () => host.close(),
        "toy-button toy-button--primary",
      );
      play.id = "demo-play";
      play.setAttribute("data-toy-default-focus", "");
      const language = languageStepper(ui);
      const menu = menuList(ui, [play, language.element]);

      // "Press <Glyph> to start": the engine puts a <toy-glyph action="menuConfirm"> where the
      // message says {glyph}. One line per device kind; the base CSS shows the one for the Active
      // Device. Touch Players have no menuConfirm Binding, so they read "Tap Play" instead.
      const keyboardHint = startHint(ui, "toy-hint--keyboard");
      const gamepadHint = startHint(ui, "toy-hint--gamepad");
      const touchHint = textElement(ui, "p", "toy-text toy-hint--touch", "title.tapToStart");

      host.element.append(title, menu, keyboardHint, gamepadHint, touchHint);
      host.focusGroup(menu); // Play is the first item and the default focus
      // Bound Values made through host.ui (the stepper's) are disposed with the Screen.
      return { dispose: () => backdrop.stop() };
    },
  });
}

/** The title Screen without a renderer: a plain backdrop (headless tests, Back to title). */
export const titleScreen: ScreenDefinition = createTitleScreen();

/** The start line for one device kind. */
function startHint(ui: UiRuntime, deviceClass: string): UiElement {
  const hint = textElement(ui, "p", `toy-text ${deviceClass}`, "title.pressToStart");
  hint.setAttribute("data-toy-glyph-glyph", "menuConfirm");
  return hint;
}
