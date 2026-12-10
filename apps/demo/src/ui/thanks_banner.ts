/**
 * The closing banner (M22 contract §17): once a Player found the wind-up key on the windowsill,
 * the center Overlay Slot shows "Thanks for playing!" over "You found the lost wind-up key." for as
 * long as the windowsill is the current Level. Both lines are String Table text (`end.thanks`,
 * `end.found`), so they follow the language; the panel is a polite live region, so screen readers
 * announce it when it appears.
 *
 * @module
 */

import type { UiRuntime } from "@toyart/engine";
import { textElement } from "./menu_elements.ts";

/** Element id of the banner. */
export const THANKS_BANNER_ID = "thanks-banner";

/** The Level (its name) on which the banner shows once the key is found. */
const ENDING_LEVEL = "windowsill";

/** Mounts the banner (hidden until the key is found); returns the function that removes it. */
export function mountThanksBanner(ui: UiRuntime): () => void {
  const banner = textElement(ui, "div", "toy-panel demo-thanks");
  banner.id = THANKS_BANNER_ID;
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  banner.append(
    textElement(ui, "h2", "toy-heading demo-thanks__title", "end.thanks"),
    textElement(ui, "p", "toy-text", "end.found"),
  );
  const bound = ui.hidden(
    banner,
    (world) =>
      !world.resource("progress").windupKeyFound ||
      world.resource("level").current !== ENDING_LEVEL,
  );
  const unmount = ui.mount("center", banner);
  return () => {
    unmount();
    bound.dispose();
  };
}
