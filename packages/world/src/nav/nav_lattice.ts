/**
 * The cell lattice one path search runs on (M16 contract §10.2): integer cell coordinates anchored
 * at the grid under the start, so every grid of the map (they share one cell size) is read at the
 * same cell centres. When the cell size divides the Chunk size (64 m, e.g. the default 500 mm), Chunk
 * grids line up exactly. Otherwise each Chunk grid answers only up to its `extent` (the Chunk edge),
 * and a lattice centre in a neighbouring Chunk reads that Chunk's cell under it, up to one cell
 * size off the neighbour's own centres.
 *
 * Internal to the nav code.
 *
 * @module
 */

import type { NavMapInternal } from "./nav_map.ts";
import type { WalkableGrid } from "./walkable_grid.ts";

/** Offset that keeps cell coordinates positive in {@link NavLattice.indexOf}. */
const COORDINATE_OFFSET = 1 << 20;
/** Row stride of {@link NavLattice.indexOf} (x fastest). */
const ROW_STRIDE = 1 << 21;

/** Cell coordinates relative to an anchor grid's origin. */
export class NavLattice {
  readonly originX: number;
  readonly originZ: number;
  readonly cellSize: number;
  readonly #map: NavMapInternal;

  constructor(map: NavMapInternal, anchor: WalkableGrid) {
    this.#map = map;
    this.originX = anchor.originX;
    this.originZ = anchor.originZ;
    this.cellSize = anchor.cellSize;
  }

  /** The column of a World Position x. */
  columnOf(x: number): number {
    return Math.floor((x - this.originX) / this.cellSize);
  }

  /** The row of a World Position z. */
  rowOf(z: number): number {
    return Math.floor((z - this.originZ) / this.cellSize);
  }

  /** World Position x of a column's cell centres. */
  centreX(column: number): number {
    return this.originX + (column + 0.5) * this.cellSize;
  }

  /** World Position z of a row's cell centres. */
  centreZ(row: number): number {
    return this.originZ + (row + 0.5) * this.cellSize;
  }

  /** True when the cell is walkable in some grid of the map (false outside every grid). */
  walkable(column: number, row: number): boolean {
    return this.#map.cellAt(this.centreX(column), this.centreZ(row)) > 0;
  }

  /** True when some grid of the map covers the cell. */
  covered(column: number, row: number): boolean {
    return this.#map.cellAt(this.centreX(column), this.centreZ(row)) >= 0;
  }

  /** The cell index used for tie-breaks: row-major, x fastest (a safe integer). */
  indexOf(column: number, row: number): number {
    return (row + COORDINATE_OFFSET) * ROW_STRIDE + (column + COORDINATE_OFFSET);
  }
}

/**
 * The walkable cell for a point: its own cell when walkable, else the walkable cell within 2 cells
 * (Chebyshev) whose centre is nearest the point (ties: lower cell index); null when none.
 */
export function snapToWalkable(
  lattice: NavLattice,
  x: number,
  z: number,
): { readonly column: number; readonly row: number; readonly snapped: boolean } | null {
  const column = lattice.columnOf(x);
  const row = lattice.rowOf(z);
  if (lattice.walkable(column, row)) return { column, row, snapped: false };
  let best: { column: number; row: number } | null = null;
  let bestDistance = Infinity;
  let bestIndex = Infinity;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      const c = column + dx;
      const r = row + dz;
      if (!lattice.walkable(c, r)) continue;
      const ex = lattice.centreX(c) - x;
      const ez = lattice.centreZ(r) - z;
      const distance = ex * ex + ez * ez;
      const index = lattice.indexOf(c, r);
      if (distance < bestDistance || (distance === bestDistance && index < bestIndex)) {
        best = { column: c, row: r };
        bestDistance = distance;
        bestIndex = index;
      }
    }
  }
  return best === null ? null : { ...best, snapped: true };
}
