/**
 * Kit Grid cells → Kit Piece instances (M11 contract §9.4, §9.5, §11.1), three-free: the cells are
 * auto-tiled on the main thread (`autoTile`, cheap), each distinct `(kit, piece, sides, opening,
 * variant)` becomes one mesh key generated once through the pool, and every cell is an instance
 * of its key (5-float transforms: x, y, z, yaw, scale).
 *
 * - `piece: "auto"` uses the Kit Set's piece; `ramp`, `stair` and `roof` ignore sides, as does
 *   `none` tiling (sides 0, so equal pieces share one mesh).
 * - Cell variant: `objectSeed(kitGrid.seed, "x,y,z") mod 4`.
 * - Cell position in the Entity's frame: `(x·cellSize, y·layerHeight, z·cellSize)` on `xz`,
 *   `(x·cellSize, y·cellSize, 0)` on `xy`; `rotation` quarter turns become a yaw about +Y for
 *   `none` tiling and explicit `ramp`/`stair`/`roof` cells.
 *
 * @module
 */

import type { ComponentData } from "@toyart/core";
import { type KitGrid, type KitPieceKind, type KitTiling, objectSeed } from "@toyart/procgen";
import { autoTile } from "@toyart/procgen/generators";

/** A Kit Set as the tiler needs it (resolved `kitPiece` params). */
export interface KitSetParams {
  readonly tiling: KitTiling;
  readonly piece: KitPieceKind;
  readonly opening: string;
}

/** One distinct Kit Piece mesh of a grid and its instances. */
export interface KitPieceGroup {
  /** `kit:<kit>|<piece>|<sides>|<opening>|<variant>|<cellSize>`. */
  readonly meshKey: string;
  /** The kitPiece params that differ from the Kit Set's. */
  readonly overrides: {
    readonly piece: KitPieceKind;
    readonly sides: number;
    readonly variant: number;
    readonly cellSize: number;
  };
  /** 5 floats per instance (x, y, z, yaw, scale), in cell order. */
  readonly transforms: Float32Array;
}

/** Pieces whose shape ignores the sides mask and follows the cell's rotation. */
const ROTATED_PIECES: ReadonlySet<string> = new Set(["ramp", "stair", "roof"]);

/** The variant 0..3 of a cell. */
export function cellVariant(seed: number, x: number, y: number, z: number): number {
  return (objectSeed(seed, `${x},${y},${z}`) >>> 0) % 4;
}

/** Groups a grid's cells by Kit Piece mesh key (see the module doc). Order: first use. */
export function tileKitGrid(
  grid: ComponentData<typeof KitGrid>,
  kit: KitSetParams,
): KitPieceGroup[] {
  const cells = grid.cells;
  const sides = autoTile(cells, grid.plane, kit.tiling);
  const groups = new Map<string, { overrides: KitPieceGroup["overrides"]; floats: number[] }>();
  for (let index = 0; index < cells.length; index++) {
    const cell = cells[index];
    const piece: KitPieceKind = cell.piece === "auto" ? kit.piece : cell.piece;
    const rotated = ROTATED_PIECES.has(piece) || kit.tiling === "none";
    const cellSides = rotated ? 0 : sides[index];
    const variant = cellVariant(grid.seed, cell.x, cell.y, cell.z);
    const meshKey =
      `kit:${grid.kit}|${piece}|${cellSides}|${kit.opening}|${variant}|${grid.cellSize}`;
    let group = groups.get(meshKey);
    if (group === undefined) {
      group = {
        overrides: { piece, sides: cellSides, variant, cellSize: grid.cellSize },
        floats: [],
      };
      groups.set(meshKey, group);
    }
    const x = cell.x * grid.cellSize;
    const y = grid.plane === "xz" ? cell.y * grid.layerHeight : cell.y * grid.cellSize;
    const z = grid.plane === "xz" ? cell.z * grid.cellSize : 0;
    const yaw = rotated ? cell.rotation * (Math.PI / 2) : 0;
    group.floats.push(x, y, z, yaw, 1);
  }
  return [...groups].map(([meshKey, group]) => ({
    meshKey,
    overrides: group.overrides,
    transforms: Float32Array.from(group.floats),
  }));
}

/** A cheap signature of a grid's data (change detection each Frame, no allocation). */
export function kitGridSignature(grid: ComponentData<typeof KitGrid>): number {
  let hash = 0x811c9dc5;
  const mix = (value: number) => {
    hash = Math.imul(hash ^ (value | 0), 0x01000193);
  };
  mix(grid.cells.length);
  mix(grid.seed);
  mix(Math.round(grid.cellSize * 1000));
  mix(Math.round(grid.layerHeight * 1000));
  mix(grid.plane === "xz" ? 1 : 2);
  for (const cell of grid.cells) {
    mix(cell.x);
    mix(cell.y);
    mix(cell.z);
    mix(cell.rotation);
    mix(cell.piece.charCodeAt(0) * 31 + cell.piece.charCodeAt(cell.piece.length - 1));
  }
  return hash >>> 0;
}
