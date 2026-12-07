/**
 * Path smoothing (M16 contract §10.2): string pulling over a cell path with grid line-of-sight. A
 * segment between two cell centres has line of sight when every cell it passes through (the
 * supercover of the segment) is walkable; a segment that passes exactly through a cell corner needs
 * both cells beside the corner, so a smoothed path never cuts a blocked corner.
 *
 * @module
 */

import type { NavLattice } from "./nav_lattice.ts";

/** A cell of a path. */
export interface PathCell {
  readonly column: number;
  readonly row: number;
}

/** True when every cell on the segment between the two cell centres is walkable (supercover). */
export function hasLineOfSight(
  lattice: NavLattice,
  from: PathCell,
  to: PathCell,
): boolean {
  let column = from.column;
  let row = from.row;
  const dx = Math.abs(to.column - from.column);
  const dz = Math.abs(to.row - from.row);
  const stepX = to.column > from.column ? 1 : -1;
  const stepZ = to.row > from.row ? 1 : -1;
  let error = dx - dz;
  let remaining = 1 + dx + dz;
  while (remaining > 0) {
    if (!lattice.walkable(column, row)) return false;
    if (remaining === 1) break; // The last cell: nothing beyond it is checked.
    if (error > 0) {
      column += stepX;
      error -= 2 * dz;
    } else if (error < 0) {
      row += stepZ;
      error += 2 * dx;
    } else {
      // Exactly through a corner: both side cells must be free.
      if (!lattice.walkable(column + stepX, row) || !lattice.walkable(column, row + stepZ)) {
        return false;
      }
      column += stepX;
      row += stepZ;
      error += 2 * dx - 2 * dz;
      remaining -= 1;
    }
    remaining -= 1;
  }
  return true;
}

/**
 * String pulling: keeps the first cell, then from each kept cell skips ahead to the farthest cell
 * that is still in line of sight, and keeps the last cell. Returns a new array.
 */
export function smoothCellPath(lattice: NavLattice, cells: readonly PathCell[]): PathCell[] {
  if (cells.length <= 2) return [...cells];
  const out: PathCell[] = [cells[0]];
  let anchor = cells[0];
  for (let i = 1; i < cells.length - 1; i++) {
    if (!hasLineOfSight(lattice, anchor, cells[i + 1])) {
      out.push(cells[i]);
      anchor = cells[i];
    }
  }
  out.push(cells[cells.length - 1]);
  return out;
}
