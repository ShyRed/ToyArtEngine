/**
 * The `kitItems` Resource (M16 contract §3.5): the offline tally (unbounded, never negative) and
 * the switch to `game.room.inventory` online.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { InventoryView } from "../../net/room_extras.ts";
import { createKitItems } from "./items_resource.ts";

/** An inventory view holding fixed counts, with a change trigger. */
function fakeInventory(counts: Record<string, number>) {
  const listeners = new Set<(view: InventoryView) => void>();
  const view = {
    slots: [],
    revision: 0,
    count: (itemId: string) => counts[itemId] ?? 0,
    move: () => Promise.resolve(),
    discard: () => Promise.resolve(),
    onChange(listener: (view: InventoryView) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as InventoryView;
  return { view, changed: () => listeners.forEach((listener) => listener(view)), listeners };
}

Deno.test("the offline tally adds, never goes below 0 and reports changes", () => {
  const items = createKitItems();
  let changes = 0;
  items.onChange(() => changes++);
  assertEquals(items.add("coin", 3), 3);
  assertEquals(items.add("coin", 1e6), 1000003);
  assertEquals(items.add("coin", -2e6), 0);
  assertEquals([items.count("coin"), changes, items.version], [0, 3, 3]);
  assertEquals([...items.tally()], []);
});

Deno.test("online the counts come from the inventory; leaving restores the tally", () => {
  const items = createKitItems();
  items.add("wood", 2);
  const inventory = fakeInventory({ wood: 9 });
  let changes = 0;
  items.onChange(() => changes++);
  items.useInventory(inventory.view);
  assertEquals(items.count("wood"), 9);
  inventory.changed();
  assertEquals(changes, 2);
  items.useInventory(null);
  assertEquals([items.count("wood"), inventory.listeners.size], [2, 0]);
});
