/**
 * The HUD label: "3 wood" in the top-left Overlay Slot. The text comes from the String Table
 * (`hud.wood` in `content/strings/en.strings.json`); `hudCounter` re-reads the number once per
 * Frame and writes the text only when it or the language changed.
 *
 * The count is the Gameplay Kit's `kitItems`: the Player's inventory in a Room (kept by the server
 * across restarts), else the wood picked up offline in this session.
 *
 * @module
 */

import { hudCounter, type UiRuntime, type World } from "@toyart/engine";

/** Element id of the counter (tests and CSS find it by this id). */
export const WOOD_COUNTER_ID = "wood-counter";

/** The wood item id (a row of `content/tables/items.table.json`). */
export const WOOD_ITEM = "wood";

/** Mounts the counter; returns the function that removes it. */
export function mountWoodCounter(ui: UiRuntime, world: World): () => void {
  const items = world.resource("kitItems");
  const counter = hudCounter(ui, {
    key: "hud.wood",
    count: () => items.count(WOOD_ITEM),
    label: "game.wood", // the name of this binding in logs and automation
  });
  counter.element.id = WOOD_COUNTER_ID;
  const unmount = ui.mount("top-left", counter.element);
  return () => {
    unmount();
    counter.dispose();
  };
}
