/**
 * Nav Maps (M16 contract §10.2): the walkable grids of a Level by key (a Chunk Key string, or a
 * Game's own key for hand-authored grids). All grids of one map share one cell size (TAE7601); the
 * first grid added to an empty map sets it.
 *
 * Lookups go through the grids in key order (the first grid containing a point answers), so two
 * maps that hold the same grids answer the same whatever order they were added in.
 *
 * @module
 */

import { navErrors } from "./nav_errors.ts";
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

/** What `findPath` needs beyond {@link NavMap}: the shared cell size and raw cell lookups. */
export interface NavMapInternal extends NavMap {
  /** The cell size every grid shares (metres); 0 while the map is empty. */
  readonly cellSize: number;
  /** Number of grids. */
  readonly size: number;
  /** The grid containing (x, z), first in key order; null outside every grid. */
  gridAt(x: number, z: number): WalkableGrid | null;
  /** The cell value under (x, z): 0 blocked, ≥ 1 walkable; -1 outside every grid. */
  cellAt(x: number, z: number): number;
  /** The keys in lookup order. */
  keys(): readonly string[];
}

/** An empty Nav Map. */
export function createNavMap(): NavMap {
  return new GridNavMap();
}

/** True when `map` is a Nav Map made by {@link createNavMap}. */
export function isNavMapInternal(map: NavMap): map is NavMapInternal {
  return map instanceof GridNavMap;
}

/** The Nav Map over sorted grids. */
class GridNavMap implements NavMapInternal {
  #version = 0;
  #cellSize = 0;
  readonly #byKey = new Map<string, WalkableGrid>();
  /** Keys and grids in key order (the lookup order). */
  #keys: string[] = [];
  #grids: WalkableGrid[] = [];

  get version(): number {
    return this.#version;
  }

  get cellSize(): number {
    return this.#cellSize;
  }

  get size(): number {
    return this.#grids.length;
  }

  add(key: string, grid: WalkableGrid): void {
    checkGrid(key, grid);
    const others = this.#byKey.size - (this.#byKey.has(key) ? 1 : 0);
    if (others > 0 && grid.cellSize !== this.#cellSize) {
      throw navErrors.navGridMismatch({
        problem:
          `grid "${key}" has cell size ${grid.cellSize}, the map's grids use ${this.#cellSize}`,
      });
    }
    this.#cellSize = grid.cellSize;
    this.#byKey.set(key, grid);
    this.#rebuild();
  }

  remove(key: string): void {
    if (!this.#byKey.delete(key)) return;
    if (this.#byKey.size === 0) this.#cellSize = 0;
    this.#rebuild();
  }

  isWalkable(x: number, z: number): boolean {
    return this.cellAt(x, z) > 0;
  }

  gridAt(x: number, z: number): WalkableGrid | null {
    const grids = this.#grids;
    for (let i = 0; i < grids.length; i++) {
      if (cellIndexIn(grids[i], x, z) >= 0) return grids[i];
    }
    return null;
  }

  cellAt(x: number, z: number): number {
    const grids = this.#grids;
    for (let i = 0; i < grids.length; i++) {
      const index = cellIndexIn(grids[i], x, z);
      if (index >= 0) return grids[i].cells[index];
    }
    return -1;
  }

  keys(): readonly string[] {
    return this.#keys;
  }

  #rebuild(): void {
    this.#keys = [...this.#byKey.keys()].sort();
    this.#grids = this.#keys.map((key) => this.#byKey.get(key)!);
    this.#version += 1;
  }
}

/**
 * Index of the cell under (x, z) in `grid`, or -1 outside it (or at or past its
 * {@link WalkableGrid.extent}). Cells own their −x/−z edges.
 */
export function cellIndexIn(grid: WalkableGrid, x: number, z: number): number {
  const localX = x - grid.originX;
  const localZ = z - grid.originZ;
  const extent = grid.extent;
  if (extent !== undefined && (localX >= extent || localZ >= extent)) return -1;
  const column = Math.floor(localX / grid.cellSize);
  const row = Math.floor(localZ / grid.cellSize);
  if (column < 0 || row < 0 || column >= grid.width || row >= grid.depth) return -1;
  return row * grid.width + column;
}

/** TAE7601 for a grid whose shape is not consistent. */
function checkGrid(key: string, grid: WalkableGrid): void {
  const valid = Number.isFinite(grid.cellSize) && grid.cellSize > 0 &&
    Number.isInteger(grid.width) && grid.width >= 1 && Number.isInteger(grid.depth) &&
    grid.depth >= 1 && Number.isFinite(grid.originX) && Number.isFinite(grid.originZ) &&
    grid.cells instanceof Uint8Array && grid.cells.length === grid.width * grid.depth &&
    (grid.extent === undefined || (Number.isFinite(grid.extent) && grid.extent > 0));
  if (!valid) {
    throw navErrors.navGridMismatch({
      problem:
        `grid "${key}" needs a positive cell size, a finite origin, integer width and depth, width × depth cells and a positive extent when set`,
    });
  }
}
