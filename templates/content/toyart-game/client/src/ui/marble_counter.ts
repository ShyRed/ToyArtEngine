/**
 * The HUD label: "2 marbles of 5" in the top-left Overlay Slot. The text comes from the String
 * Table (`hud.marbles` in `content/strings/en.strings.json`); `hudCounter` re-reads the `marbles`
 * Resource once per Frame and writes the text only when a number or the language changed.
 *
 * @module
 */

import { hudCounter, type UiRuntime } from "@toyart/engine";

/** Element id of the counter (tests and CSS find it by this id). */
export const MARBLE_COUNTER_ID = "marble-counter";

/** Mounts the counter; returns the function that removes it. */
export function mountMarbleCounter(ui: UiRuntime): () => void {
  const counter = hudCounter(ui, {
    key: "hud.marbles",
    count: (world) => world.resource("marbles").collected,
    max: (world) => world.resource("marbles").total,
    label: "game.marbles", // the name of this binding in logs and automation
  });
  counter.element.id = MARBLE_COUNTER_ID;
  const unmount = ui.mount("top-left", counter.element);
  return () => {
    unmount();
    counter.dispose();
  };
}
