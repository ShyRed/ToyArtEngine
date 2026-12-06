/**
 * Plugin "kitItems" (M16 contract §3.5): the `kitItems` Resource (always installed by
 * createKitPlugin). Once the Game handle exists, a joined Room switches the counts to
 * `game.room.inventory`; leaving it goes back to the offline tally.
 *
 * One shared Plugin object per program (its Resources are created per World), so every feature that
 * needs it may list it in its own `plugins` and the registry keeps one copy.
 *
 * @module
 */

import { definePlugin, defineResource, defineSystem, type Plugin, type World } from "@toyart/core";
import { createGameAttachment } from "../flags/game_attachment.ts";
import { createKitItems, type KitItems, type KitItemsControl } from "./items_resource.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    /** M16 §3.5: item counts (the inventory online, a local tally offline). */
    kitItems: KitItems;
  }
}

/** The kit's control side of the `kitItems` Resource of `world`. */
export function kitItemsControlOf(world: World): KitItemsControl {
  return world.resource("kitItems") as KitItemsControl;
}

/** Resource "kitItems". */
export const KitItemsResource = defineResource("kitItems", {
  doc:
    "Item counts: game.room.inventory online, an unbounded session-only tally offline (M16 §3.5).",
  create: (): KitItems => createKitItems(),
});

const attachment = createGameAttachment((game, world) => {
  const items = kitItemsControlOf(world);
  const sync = (): void => items.useInventory(game.room.info !== null ? game.room.inventory : null);
  sync();
  return [game.room.onChange(sync), () => items.useInventory(null)];
});

/** Links the counts to the Room's inventory once the Game handle exists. */
const link = defineSystem({
  phase: "preTick",
  doc: "Links the item counts to the Room's inventory once the Game handle exists.",
  run(world) {
    attachment.ensure(world);
  },
});

let shared: Plugin | null = null;

/** Plugin "kitItems": the kitItems Resource (always installed by createKitPlugin). The same object on every call. */
export function createItemsPlugin(): Plugin {
  shared ??= definePlugin({
    name: "kitItems",
    doc: "The kitItems Resource (always installed by createKitPlugin).",
    resources: [KitItemsResource],
    systems: { link },
    setup: (world) => () => attachment.dispose(world),
  });
  return shared;
}
