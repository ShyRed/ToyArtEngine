/**
 * The `kitItems` Resource's type (M16 contract §3.5): item counts, from `game.room.inventory`
 * online and from an unbounded, session-only local tally offline.
 *
 * @module
 */

/** Resource "kitItems". */
export interface KitItems {
  /** Online: `game.room.inventory.count`; offline: the local tally. */
  count(itemId: string): number;
  /** Increments on every change. */
  readonly version: number;
  /** Calls `listener` after each change; returns the unsubscribe. */
  onChange(listener: () => void): () => void;
}
