/**
 * Pure cell math of the Kit brush (EDT-09, M11 contract §13.1): the cell under a point of the
 * paint plane, the cells a drag passes between two pointer samples (Bresenham), and adding or
 * removing cells while keeping a Kit Grid's `cells` sorted by (y, z, x) and unique (§9.5).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { KitCellKey, KitPieceKind } from "@toyart/procgen";
import { sortKitCells } from "@toyart/procgen/generators";

/** One painted cell of a `kitGrid` Component (§9.5). */
export interface KitCell extends KitCellKey {
  readonly piece: "auto" | KitPieceKind;
  /** Quarter turns about the plane normal, 0..3. */
  readonly rotation: number;
}

/** The paint plane of a Kit Grid in its Entity's local frame. */
export type KitPlane = "xz" | "xy";

/** "x,y,z": one key per cell. */
export function cellKey(cell: KitCellKey): string {
  return `${cell.x},${cell.y},${cell.z}`;
}

/**
 * The cell containing `local` (a point in the grid Entity's local frame, on the paint plane).
 * Cells are centred on multiples of `cellSize` (a piece's pivot is the bottom centre of its cell).
 * `xz`: x and z from the point, y is the height layer `layer`. `xy`: x and y from the point, z 0.
 */
export function cellAtPoint(
  local: Vec3,
  plane: KitPlane,
  cellSize: number,
  layer: number,
): KitCellKey {
  const index = (value: number) => Math.round(value / cellSize) + 0; // + 0 turns -0 into 0
  return plane === "xz"
    ? { x: index(local.x), y: layer, z: index(local.z) }
    : { x: index(local.x), y: index(local.y), z: 0 };
}

/** The centre of `cell` in the grid Entity's local frame (bottom centre for `xz`). */
export function cellCenter(
  cell: KitCellKey,
  plane: KitPlane,
  cellSize: number,
  layerHeight: number,
): Vec3 {
  return plane === "xz"
    ? { x: cell.x * cellSize, y: cell.y * layerHeight, z: cell.z * cellSize }
    : { x: cell.x * cellSize, y: cell.y * cellSize, z: 0 };
}

/** The two in-plane axes of a cell key: (x, z) for `xz`, (x, y) for `xy`. */
function planeAxes(plane: KitPlane): readonly ["x", "z" | "y"] {
  return plane === "xz" ? ["x", "z"] : ["x", "y"];
}

/**
 * Every cell on the line from `from` to `to` (both included), in order, by Bresenham's algorithm on
 * the plane's two axes; the off-plane coordinate is `to`'s. A drag fills the cells between two
 * pointer samples with it, so a fast stroke leaves no gaps.
 */
export function cellLine(from: KitCellKey, to: KitCellKey, plane: KitPlane): KitCellKey[] {
  const [u, v] = planeAxes(plane);
  let a = from[u];
  let b = from[v];
  const endA = to[u];
  const endB = to[v];
  const stepA = Math.sign(endA - a);
  const stepB = Math.sign(endB - b);
  const deltaA = Math.abs(endA - a);
  const deltaB = -Math.abs(endB - b);
  let error = deltaA + deltaB;
  const cells: KitCellKey[] = [];
  for (;;) {
    cells.push({ ...to, [u]: a, [v]: b });
    if (a === endA && b === endB) return cells;
    const doubled = 2 * error;
    if (doubled >= deltaB) {
      error += deltaB;
      a += stepA;
    }
    if (doubled <= deltaA) {
      error += deltaA;
      b += stepB;
    }
  }
}

/**
 * `cells` with `added` painted over them (an added cell replaces one at the same coordinates) and
 * `removed` erased, sorted by (y, z, x) and unique: the form a `kitGrid` stores (TAE7913 otherwise).
 */
export function editCells(
  cells: readonly KitCell[],
  added: readonly KitCell[],
  removed: readonly KitCellKey[],
): KitCell[] {
  const byKey = new Map<string, KitCell>();
  for (const cell of cells) byKey.set(cellKey(cell), cell);
  for (const cell of removed) byKey.delete(cellKey(cell));
  for (const cell of added) {
    byKey.set(cellKey(cell), {
      x: cell.x,
      y: cell.y,
      z: cell.z,
      piece: cell.piece,
      rotation: cell.rotation,
    });
  }
  return sortKitCells([...byKey.values()]);
}

/** The keys of `cells`, sorted by (y, z, x) and unique (the test hook's `lastCells`). */
export function sortedCellKeys(cells: readonly KitCellKey[]): KitCellKey[] {
  return sortKitCells(cells.map((cell) => ({ x: cell.x, y: cell.y, z: cell.z })));
}
