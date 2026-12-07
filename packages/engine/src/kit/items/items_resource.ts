/**
 * The `kitItems` Resource (M16 contract §3.5): item counts, from `game.room.inventory` online and
 * from an unbounded, session-only local tally offline (no Save in M16). The kit's offline rules
 * (collectibles, Build Mode costs) change the tally through {@link KitItemsControl}.
 *
 * @module
 */

import type { InventoryView } from "../../net/room_extras.ts";

/** Resource "kitItems". */
export interface KitItems {
  /** Online: `game.room.inventory.count`; offline: the local tally. */
  count(itemId: string): number;
  /** Increments on every change. */
  readonly version: number;
  /** Calls `listener` after each change; returns the unsubscribe. */
  onChange(listener: () => void): () => void;
}

/** The kit's side of the Resource. */
export interface KitItemsControl extends KitItems {
  /** Adds to the offline tally (negative removes; never below 0). Returns the new count. */
  add(itemId: string, count: number): number;
  /** The offline tally of every item with a count above 0. */
  tally(): ReadonlyMap<string, number>;
  /** Online: counts come from this inventory; null goes back to the tally. */
  useInventory(inventory: InventoryView | null): void;
}

/** Creates the Resource value. */
export function createKitItems(): KitItemsControl {
  return new Items();
}

class Items implements KitItemsControl {
  #version = 0;
  readonly #tally = new Map<string, number>();
  readonly #listeners = new Set<() => void>();
  #inventory: InventoryView | null = null;
  #unsubscribe: (() => void) | null = null;

  get version(): number {
    return this.#version;
  }

  count(itemId: string): number {
    if (this.#inventory !== null) return this.#inventory.count(itemId);
    return this.#tally.get(itemId) ?? 0;
  }

  add(itemId: string, count: number): number {
    const next = Math.max(0, (this.#tally.get(itemId) ?? 0) + Math.trunc(count));
    if (next === 0) this.#tally.delete(itemId);
    else this.#tally.set(itemId, next);
    if (this.#inventory === null) this.#changed();
    return next;
  }

  tally(): ReadonlyMap<string, number> {
    return this.#tally;
  }

  useInventory(inventory: InventoryView | null): void {
    if (inventory === this.#inventory) return;
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.#inventory = inventory;
    if (inventory !== null) this.#unsubscribe = inventory.onChange(() => this.#changed());
    this.#changed();
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #changed(): void {
    this.#version += 1;
    for (const listener of [...this.#listeners]) listener();
  }
}
