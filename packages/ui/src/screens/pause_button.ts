/**
 * The touch pause button `openOn` mounts (M05 contract §11.2): a `.toy-pause-button` round icon
 * button in `top-right` (`aria-label` from `engine.pause` through `data-toy-label`), with a
 * self-drawn two-bar icon. Base CSS shows it only under `[data-toy-device="touch"]`, because the
 * M01 touch controls have no pause control and M05 adds no Touch Binding. Once the M18 touch
 * runtime shows a bound `menu` button (`Touch.Menu`), `TOUCH_CSS` hides this one.
 *
 * @module
 */

import type { UiDocument, UiElement } from "../dom/ui_dom.ts";

const SVG = "http://www.w3.org/2000/svg";

/** The two-bar pause icon (decorative: the button's aria-label names it). */
function pauseIcon(document: UiDocument): UiElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const x of ["6", "14"]) {
    const bar = document.createElementNS(SVG, "rect");
    bar.setAttribute("x", x);
    bar.setAttribute("y", "5");
    bar.setAttribute("width", "4");
    bar.setAttribute("height", "14");
    bar.setAttribute("rx", "1.5");
    bar.setAttribute("fill", "currentColor");
    svg.append(bar);
  }
  return svg;
}

/** Builds the pause button; `activate` runs on click. */
export function createPauseButton(document: UiDocument, activate: () => void): UiElement {
  const button = document.createElement("button");
  button.setAttribute("type", "button");
  button.setAttribute("class", "toy-icon-button toy-pause-button");
  button.setAttribute("data-toy-label", "engine.pause");
  button.append(pauseIcon(document));
  button.addEventListener("click", () => activate());
  return button;
}
