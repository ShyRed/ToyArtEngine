/**
 * The HUD: Player 1's hearts and the coin counter in the top-left Overlay Slot, built from the
 * engine's HUD widgets. Both re-read their numbers once per Frame and write the page only when a
 * number or the language changed.
 *
 * - Hearts: the `health` of Player 1's Character (the kit's Component; 3 in `content/levels/`).
 * - Coins: `kitItems.count("coin")`, the kit's tally offline and the server's inventory in a Room,
 *   on a plate with a coin icon (HUD kit v2).
 *
 * @module
 */

import { hudCounter, hudHearts, type UiRuntime, type World } from "@toyart/engine";
import type { IconName } from "@toyart/ui";
import { COIN_ITEM } from "../meadows.ts";

/** Element id of the hearts (tests and CSS find it by this id). */
export const HEARTS_ID = "hearts";
/** Element id of the coin counter. */
export const COIN_COUNTER_ID = "coin-counter";
/** The coin counter's icon, from the engine's icon sprite. */
export const COIN_ICON: IconName = "coins";

/** The `health` of Player 1's Character, or undefined while it has none. */
function playerHealth(world: World): { current: number; max: number } | undefined {
  for (const entity of world.query({ with: ["playerInput", "health"] }).entities) {
    if (entity.playerInput.slot === 0) return entity.health;
  }
  return undefined;
}

/** The coins Player 1 holds. */
export function heldCoins(world: World): number {
  return world.resource("kitItems").count(COIN_ITEM);
}

/** Mounts the hearts and the coin counter; returns the function that removes them. */
export function mountHud(ui: UiRuntime): () => void {
  const hearts = hudHearts(ui, {
    value: (world) => playerHealth(world)?.current ?? 0,
    max: (world) => playerHealth(world)?.max ?? 0,
    label: "game.hearts",
  });
  hearts.element.setAttribute("id", HEARTS_ID);
  // HUD kit v2: the coin icon bumps on every pickup and the number counts up to the new total.
  const coins = hudCounter(ui, {
    key: "hud.coins",
    count: heldCoins,
    label: "game.coins",
    icon: COIN_ICON,
  });
  coins.element.setAttribute("id", COIN_COUNTER_ID);
  const unmountHearts = ui.mount("top-left", hearts.element);
  const unmountCoins = ui.mount("top-left", coins.element);
  return () => {
    unmountCoins();
    unmountHearts();
    coins.dispose();
    hearts.dispose();
  };
}
