/**
 * The HUD label: "2 marbles of 5" with an icon on a HUD plate in the top-left Overlay Slot (HUD kit
 * v2: a new count counts up and pulses, a pickup bumps the icon). The text comes from the String
 * Table (`hud.marbles` in `content/strings/en.strings.json`); `hudCounter` re-reads the numbers once
 * per Frame and writes the text only when a number or the language changed.
 *
 * Offline it counts the marbles collected in this Level; in a Room it shows the marbles in the
 * Player's inventory (the server's count, kept across restarts) of those held plus still lying
 * around.
 *
 * @module
 */

import { hudCounter, type UiRuntime } from "@toyart/engine";
import { heldMarbles, marbleTotal } from "../marbles.ts";

/** Element id of the counter (tests and CSS find it by this id). */
export const MARBLE_COUNTER_ID = "marble-counter";
/** The counter's icon (the engine's icon sprite; any of its names works). */
export const MARBLE_ICON = "coins";

/** Mounts the counter; returns the function that removes it. */
export function mountMarbleCounter(ui: UiRuntime): () => void {
  const counter = hudCounter(ui, {
    key: "hud.marbles",
    count: heldMarbles,
    max: marbleTotal,
    label: "game.marbles", // the name of this binding in logs and automation
    icon: MARBLE_ICON,
  });
  counter.element.id = MARBLE_COUNTER_ID;
  const unmount = ui.mount("top-left", counter.element);
  return () => {
    unmount();
    counter.dispose();
  };
}
