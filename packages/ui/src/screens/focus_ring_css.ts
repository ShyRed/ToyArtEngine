/**
 * The focus ring by input device (UI-22, M22 contract §13.4): while the Player uses a keyboard or
 * a gamepad (`data-toy-input` on the Overlay root, `input_device_attribute.ts`) every focused
 * control shows the ring, also one focused by script (a Screen's default focus); with a pointer or
 * touch only `:focus-visible` does, so a click or a tap leaves no ring behind. The ring reads the
 * `--toy-color-focus` token; high contrast widens it (as in `BASE_CSS`).
 *
 * The Screens part adds one `<style data-toyart-focus-ring>` to the Overlay root when it attaches.
 *
 * @module
 */

import type { UiDocument, UiElement } from "../dom/ui_dom.ts";

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";
/** The ring itself. */
const RING =
  "outline: var(--toy-focus-ring-width, 3px) solid var(--toy-color-focus); outline-offset: 3px;";

/** The focus ring rules keyed on `data-toy-input`. */
export const FOCUS_RING_CSS: string =
  `${O}[data-toy-input="keyboard"] :focus, ${O}[data-toy-input="gamepad"] :focus { ${RING} }
${O}[data-toy-input="pointer"] :focus:not(:focus-visible), ${O}[data-toy-input="touch"] :focus:not(:focus-visible) { outline: none; }
${O}[data-toy-input="keyboard"][data-toy-high-contrast="true"] :focus, ${O}[data-toy-input="gamepad"][data-toy-high-contrast="true"] :focus { outline-width: 4px; }
`;

/** Adds the focus ring rules to the Overlay `root` once. */
export function ensureFocusRingCss(root: UiElement, document: UiDocument): void {
  if (root.querySelector("style[data-toyart-focus-ring]") !== null) return;
  const style = document.createElement("style");
  style.setAttribute("data-toyart-focus-ring", "");
  style.textContent = FOCUS_RING_CSS;
  root.append(style);
}
