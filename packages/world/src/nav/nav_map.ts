/**
 * Nav Maps (M16 contract §10.2): the walkable grids of a Level by key (a Chunk Key string, or a
 * Game's own key for hand-authored grids). All grids of one map share one cell size (TAE7601).
 *
 * @module
 */

import type { WalkableGrid } from "./walkable_grid.ts";

/** The walkable grids pathfinding searches. */
export interface NavMap {
  /** Adds or replaces the grid under `key`. TAE7601 when its `cellSize` differs from the map's. */
  add(key: string, grid: WalkableGrid): void;
  /** Removes the grid under `key` (no-op when absent). */
  remove(key: string): void;
  /** Increments on every add and remove (path caches compare it). */
  readonly version: number;
  /** True when the cell under (x, z) is walkable; false outside every grid. */
  isWalkable(x: number, z: number): boolean;
}

/** An empty Nav Map. */
export function createNavMap(): NavMap {
  throw new Error("not implemented: createNavMap");
}
