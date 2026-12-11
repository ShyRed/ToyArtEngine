/**
 * The HUD labels in the top-left Overlay Slot: "No key" / "Gate key" and "1 flower of 3", each on
 * a HUD plate with an icon (HUD kit v2: a new count counts up and pulses, a pickup bumps the icon,
 * and on phones with large text only the icon and the number show). The texts
 * come from the String Table (`hud.key`, `hud.flowers` in `content/strings/en.strings.json`);
 * `hudCounter` re-reads the numbers once per Frame and writes the text only when a number or the
 * language changed.
 *
 * The counts come from the Gameplay Kit's `kitItems` Resource: the Player's inventory in a Room
 * (the server's count), the local tally offline.
 *
 * @module
 */

import { hudCounter, type UiRuntime, type World } from "@toyart/engine";

/** The item id of the gate key (a row of `content/tables/items.table.json`). */
export const KEY_ITEM = "key";
/** The item id of the flowers. */
export const FLOWER_ITEM = "flower";
/** The key counter's icon (the engine's icon sprite). */
export const KEY_ICON = "key";
/** The flower counter's icon (the sprite has no flower; sparkles read as "something to pick"). */
export const FLOWER_ICON = "sparkles";

/** Flowers the Player holds plus the ones still lying in the garden. */
export function flowerTotal(world: World): number {
  let lying = 0;
  for (const entity of world.query({ with: ["collectible"] }).entities) {
    if (entity.collectible.item === FLOWER_ITEM) lying++;
  }
  return world.resource("kitItems").count(FLOWER_ITEM) + lying;
}

/** Mounts both counters; returns the function that removes them. */
export function mountItemCounters(ui: UiRuntime): () => void {
  const key = hudCounter(ui, {
    key: "hud.key",
    count: (world) => world.resource("kitItems").count(KEY_ITEM),
    label: "game.key",
    icon: KEY_ICON,
  });
  const flowers = hudCounter(ui, {
    key: "hud.flowers",
    count: (world) => world.resource("kitItems").count(FLOWER_ITEM),
    max: flowerTotal,
    label: "game.flowers",
    icon: FLOWER_ICON,
  });
  key.element.id = "key-counter";
  flowers.element.id = "flower-counter";
  const unmountKey = ui.mount("top-left", key.element);
  const unmountFlowers = ui.mount("top-left", flowers.element);
  return () => {
    unmountFlowers();
    unmountKey();
    flowers.dispose();
    key.dispose();
  };
}
