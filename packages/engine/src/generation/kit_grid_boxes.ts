/**
 * The collider boxes of one Kit Grid (M11 contract §12.4), in the Kit Grid Entity's local frame:
 *
 * - `area` pieces (`floor`, `path`) merge into one box per row run: consecutive x in the same row
 *   and height layer (greedy along x).
 * - `line` pieces (`wall`, `corner`, `fence`) get one box per axis with arms (east–west, then
 *   north–south) of the Kit Set's thickness, reaching from the cell center to each connected edge;
 *   an unconnected piece is a post of thickness × thickness.
 * - `none` tiling and explicit `ramp`, `stair` and `roof` pieces get one box of the cell footprint.
 *
 * Every box is the Kit Set's `height` tall and sits on the cell's layer (pivot bottom center,
 * §9.2), exactly where render draws the piece: at `(x·cellSize, y·layerHeight, z·cellSize)` on the
 * `xz` plane and at `(x·cellSize, y·cellSize, 0)` on `xy`, upright along +Y in both cases, with
 * the piece's north towards −Z. On `xy` the cell's `y` is its layer (one cell size per layer) and
 * auto-tiling's north (+y neighbour) therefore turns into the piece's −Z arm, as in the mesh.
 *
 * Pure; internal module.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import {
  type KitPieceKind,
  type KitTiling,
  SIDE_EAST,
  SIDE_NORTH,
  SIDE_SOUTH,
  SIDE_WEST,
} from "@toyart/procgen";
import { autoTile } from "@toyart/procgen/generators";

/** One collider box: center and full size, in the Kit Grid Entity's local frame, meters. */
export interface KitColliderBox {
  readonly center: Vec3;
  readonly size: Vec3;
}

/** The Kit Set params the boxes depend on (resolved `kitPiece@1` params). */
export interface KitSetShape {
  readonly tiling: KitTiling;
  readonly piece: KitPieceKind;
  readonly height: number;
  readonly thickness: number;
}

/** One painted cell (the `kitGrid` cell fields the boxes read). */
export interface KitGridCell {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly piece: "auto" | KitPieceKind;
}

/** The `kitGrid` fields the boxes read. */
export interface KitGridLayout {
  readonly plane: "xz" | "xy";
  readonly cellSize: number;
  readonly layerHeight: number;
  readonly cells: readonly KitGridCell[];
}

/** A cell in plane coordinates: `u` along x, `v` along the plane's second axis, `layer` across it. */
interface PlaneCell {
  readonly u: number;
  readonly v: number;
  readonly layer: number;
}

const AREA_PIECES: ReadonlySet<KitPieceKind> = new Set(["floor", "path"]);
const LINE_PIECES: ReadonlySet<KitPieceKind> = new Set(["wall", "corner", "fence"]);

/** The collider boxes of a Kit Grid painted with a Kit Set of `shape`. */
export function kitGridBoxes(grid: KitGridLayout, shape: KitSetShape): KitColliderBox[] {
  const sides = autoTile(grid.cells, grid.plane, shape.tiling);
  const boxes: KitColliderBox[] = [];
  const areaCells: PlaneCell[] = [];
  grid.cells.forEach((cell, index) => {
    const piece = cell.piece === "auto" ? shape.piece : cell.piece;
    const at = planeCell(grid, cell);
    if (shape.tiling === "none" || (!AREA_PIECES.has(piece) && !LINE_PIECES.has(piece))) {
      boxes.push(planeBox(grid, shape, at, [-0.5, 0.5], [-0.5, 0.5]));
    } else if (AREA_PIECES.has(piece)) {
      areaCells.push(at);
    } else {
      boxes.push(...lineBoxes(grid, shape, at, sides[index]));
    }
  });
  boxes.push(...areaRunBoxes(grid, shape, areaCells));
  return boxes;
}

function planeCell(grid: KitGridLayout, cell: KitGridCell): PlaneCell {
  return grid.plane === "xz"
    ? { u: cell.x, v: cell.z, layer: cell.y }
    : { u: cell.x, v: 0, layer: cell.y };
}

/**
 * A box over a cell; `uSpan` and `vSpan` are the box's extent in cell units relative to the cell
 * center (−0.5..0.5 is the whole cell).
 */
function planeBox(
  grid: KitGridLayout,
  shape: KitSetShape,
  at: PlaneCell,
  uSpan: readonly [number, number],
  vSpan: readonly [number, number],
): KitColliderBox {
  const c = grid.cellSize;
  const uCenter = (at.u + (uSpan[0] + uSpan[1]) / 2) * c;
  const vCenter = (at.v + (vSpan[0] + vSpan[1]) / 2) * c;
  const uSize = (uSpan[1] - uSpan[0]) * c;
  const vSize = (vSpan[1] - vSpan[0]) * c;
  const h = shape.height;
  const layerStep = grid.plane === "xz" ? grid.layerHeight : c;
  return {
    center: { x: uCenter, y: at.layer * layerStep + h / 2, z: vCenter },
    size: { x: uSize, y: h, z: vSize },
  };
}

/** Arms of a line piece: one box east–west, one north–south, or a post when unconnected. */
function lineBoxes(
  grid: KitGridLayout,
  shape: KitSetShape,
  at: PlaneCell,
  sides: number,
): KitColliderBox[] {
  const half = Math.min(shape.thickness / grid.cellSize, 1) / 2;
  const post: [number, number] = [-half, half];
  const east = (sides & SIDE_EAST) !== 0;
  const west = (sides & SIDE_WEST) !== 0;
  // The piece's north arm points to −Z on both planes (the mesh is the same).
  const towardMinusV = (sides & SIDE_NORTH) !== 0;
  const towardPlusV = (sides & SIDE_SOUTH) !== 0;
  const boxes: KitColliderBox[] = [];
  if (east || west) {
    boxes.push(planeBox(grid, shape, at, [west ? -0.5 : -half, east ? 0.5 : half], post));
  }
  if (towardMinusV || towardPlusV) {
    boxes.push(
      planeBox(grid, shape, at, post, [towardMinusV ? -0.5 : -half, towardPlusV ? 0.5 : half]),
    );
  }
  if (boxes.length === 0) boxes.push(planeBox(grid, shape, at, post, post));
  return boxes;
}

/** One box per run of consecutive `u` in the same row (`v`) and layer. */
function areaRunBoxes(
  grid: KitGridLayout,
  shape: KitSetShape,
  cells: readonly PlaneCell[],
): KitColliderBox[] {
  const sorted = [...cells].sort((a, b) => a.layer - b.layer || a.v - b.v || a.u - b.u);
  const boxes: KitColliderBox[] = [];
  let start = 0;
  for (let i = 1; i <= sorted.length; i++) {
    const previous = sorted[i - 1];
    const current = sorted[i];
    const continues = current !== undefined && current.layer === previous.layer &&
      current.v === previous.v && current.u === previous.u + 1;
    if (continues) continue;
    const first = sorted[start];
    const length = previous.u - first.u + 1;
    boxes.push(planeBox(grid, shape, first, [-0.5, length - 0.5], [-0.5, 0.5]));
    start = i;
  }
  return boxes;
}
