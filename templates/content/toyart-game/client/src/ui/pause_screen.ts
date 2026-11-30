/**
 * The pause Screen: a "Paused" heading and a Resume button. `game_ui_plugin.ts` opens it on the
 * `pause` Action (Escape / gamepad Start; a touch pause button on phones). While it is open the
 * world holds still (`holdTicks`), and Resume, Escape or Start close it again.
 *
 * Texts are String Table keys in `data-toy-text`: the engine fills in the words when the element is
 * mounted and again after a language switch. Elements are created through `ui.document`, never the
 * global `document`, so the Screen also works in headless tests with a fake document.
 *
 * @module
 */

import { defineScreen, type ScreenDefinition } from "@toyart/engine";

/** Name of the pause Screen. */
export const PAUSE_SCREEN = "game.pause";

/** The pause Screen definition. */
export const pauseScreen: ScreenDefinition = defineScreen({
  name: PAUSE_SCREEN,
  doc: "Pause: the world holds still until Resume.",
  holdTicks: true,
  mount(host) {
    const document = host.ui.document!; // mount only runs with a document
    const title = document.createElement("h1");
    title.setAttribute("class", "toy-heading");
    title.setAttribute("data-toy-text", "menu.paused");
    title.setAttribute("data-toy-screen-title", "");

    const resume = document.createElement("button");
    resume.setAttribute("type", "button");
    resume.setAttribute("class", "toy-button toy-button--primary");
    resume.setAttribute("data-toy-text", "menu.resume");
    resume.id = "resume";
    resume.addEventListener("click", () => host.close());

    host.element.append(title, resume);
    // Arrow keys, the D-pad and the left stick move the focus between the Screen's buttons.
    host.focusGroup(host.element);
  },
});
