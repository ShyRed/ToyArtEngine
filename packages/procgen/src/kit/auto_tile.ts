/**
 * Auto-tiling (PROC-06; M11 contract §9.4, ADR 0080): each cell's sides mask from its four
 * neighbours. Derived at render time, never stored.
 *
 * @module
 */

import { type KitTiling, SIDE_EAST, SIDE_NORTH, SIDE_SOUTH, SIDE_WEST } from "./kit_piece_kinds.ts";

/** A cell position in a Kit Grid. */
export interface KitCellKey {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The shape of a tiled cell: line shapes, then area shapes. */
export type KitTileShape =
  | "isolated"
  | "end"
  | "straight"
  | "corner"
  | "tee"
  | "cross"
  | "single"
  | "edge"
  | "outerCorner"
  | "strip"
  | "peninsula"
  | "center";

/** Neighbour offsets per side bit, by plane: [bit, dx, dy, dz]. */
const NEIGHBOURS = {
  // xz: north is −Z at the same height layer.
  xz: [[SIDE_NORTH, 0, 0, -1], [SIDE_EAST, 1, 0, 0], [SIDE_SOUTH, 0, 0, 1], [SIDE_WEST, -1, 0, 0]],
  // xy: north is +Y at the same depth.
  xy: [[SIDE_NORTH, 0, 1, 0], [SIDE_EAST, 1, 0, 0], [SIDE_SOUTH, 0, -1, 0], [SIDE_WEST, -1, 0, 0]],
} as const;

/**
 * Pure: for each cell, the sides mask from its 4 neighbours in the paint plane at the same height
 * layer (xz: ±x, ±z at equal y; xy: ±x, ±y at equal z, where "north" is +y). For `area` a set bit
 * is a neighbour present, for `line` a connection to it; `none` tiling returns 0 for every cell.
 * Output order = input order.
 */
export function autoTile(
  cells: readonly KitCellKey[],
  plane: "xz" | "xy",
  tiling: KitTiling,
): Uint8Array {
  const masks = new Uint8Array(cells.length);
  if (tiling === "none") return masks;
  const occupied = new Set(cells.map((cell) => cellId(cell.x, cell.y, cell.z)));
  cells.forEach((cell, index) => {
    let mask = 0;
    for (const [bit, dx, dy, dz] of NEIGHBOURS[plane]) {
      if (occupied.has(cellId(cell.x + dx, cell.y + dy, cell.z + dz))) mask |= bit;
    }
    masks[index] = mask;
  });
  return masks;
}

/** Classification for tests and the editor's status line. */
export function tileShape(sides: number, tiling: KitTiling): KitTileShape {
  const count = bitCount(sides & 15);
  const opposite = sides === (SIDE_NORTH | SIDE_SOUTH) || sides === (SIDE_EAST | SIDE_WEST);
  if (tiling === "area") {
    if (count === 0) return "single";
    if (count === 1) return "peninsula";
    if (count === 2) return opposite ? "strip" : "outerCorner";
    return count === 3 ? "edge" : "center";
  }
  if (count === 0) return "isolated";
  if (count === 1) return "end";
  if (count === 2) return opposite ? "straight" : "corner";
  return count === 3 ? "tee" : "cross";
}

/** "x,y,z": the key of one cell. */
export function cellId(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

function bitCount(value: number): number {
  let count = 0;
  for (let v = value; v !== 0; v &= v - 1) count++;
  return count;
}
