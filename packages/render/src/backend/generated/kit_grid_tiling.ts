/**
 * Kit Grid cells → Kit Piece instances (M11 contract §9.4, §9.5, §11.1), three-free: the cells are
 * auto-tiled on the main thread (`autoTile`, cheap), each distinct `(kit, piece, sides, opening,
 * variant)` becomes one mesh key generated once through the pool, and every cell is an instance
 * of its key (5-float transforms: x, y, z, yaw, scale).
 *
 * - `piece: "auto"` uses the Kit Set's piece; `ramp`, `stair` and `roof` ignore sides, as does
 *   `none` tiling (sides 0, so equal pieces share one mesh).
 * - Cell variant: `objectSeed(kitGrid.seed, "x,y,z") mod 4`.
 * - A grid cell size outside the `kitPiece@1` range ({@link PIECE_CELL_SIZE}) generates the piece
 *   at the clamped size and draws it with `footprintScale = cellSize / clamped` along X and Z, so
 *   the drawn footprint is the grid's cell, as the Kit Grid colliders are (§9.5, §12.4).
 * - Cell position in the Entity's frame: `(x·cellSize, y·layerHeight, z·cellSize)` on `xz`,
 *   `(x·cellSize, y·cellSize, 0)` on `xy`; `rotation` quarter turns become a yaw about +Y for
 *   `none` tiling and explicit `ramp`/`stair`/`roof` cells.
 *
 * @module
 */

import { type ComponentData, isToyArtError, type ToyArtError } from "@toyart/core";
import { type KitGrid, type KitPieceKind, type KitTiling, objectSeed } from "@toyart/procgen";
import { autoTile, sortKitCells, validateKitCells } from "@toyart/procgen/generators";

/** A Kit Set as the tiler needs it (resolved `kitPiece` params). */
export interface KitSetParams {
  readonly tiling: KitTiling;
  readonly piece: KitPieceKind;
  readonly opening: string;
}

/** Limits of the `kitPiece@1` cellSize param (a grid's own range, 0.25..8, is wider). */
export const PIECE_CELL_SIZE = { min: 0.5, max: 4 } as const;

/** One distinct Kit Piece mesh of a grid and its instances. */
export interface KitPieceGroup {
  /** `kit:<kit>|<piece>|<sides>|<opening>|<variant>|<cellSize>`. */
  readonly meshKey: string;
  /** The kitPiece params that differ from the Kit Set's (`cellSize` clamped to the param range). */
  readonly overrides: {
    readonly piece: KitPieceKind;
    readonly sides: number;
    readonly variant: number;
    readonly cellSize: number;
  };
  /** The grid's cell size over the generated one: the X/Z scale every instance is drawn with. */
  readonly footprintScale: number;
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
  const pieceCellSize = Math.min(PIECE_CELL_SIZE.max, Math.max(PIECE_CELL_SIZE.min, grid.cellSize));
  const footprintScale = grid.cellSize / pieceCellSize;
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
        overrides: { piece, sides: cellSides, variant, cellSize: pieceCellSize },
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
    footprintScale,
    transforms: Float32Array.from(group.floats),
  }));
}

/** A cheap signature of a grid's data (change detection each Frame, no allocation). */
export function kitGridSignature(grid: ComponentData<typeof KitGrid>): number {
  let hash = 0x811c9dc5;
  hash = mix(hash, grid.cells.length);
  hash = mix(hash, grid.seed);
  hash = mix(hash, Math.round(grid.cellSize * 1000));
  hash = mix(hash, Math.round(grid.layerHeight * 1000));
  hash = mix(hash, grid.plane === "xz" ? 1 : 2);
  const cells = grid.cells;
  for (let index = 0; index < cells.length; index++) {
    const cell = cells[index];
    hash = mix(hash, cell.x);
    hash = mix(hash, cell.y);
    hash = mix(hash, cell.z);
    hash = mix(hash, cell.rotation);
    hash = mix(hash, cell.piece.charCodeAt(0) * 31 + cell.piece.charCodeAt(cell.piece.length - 1));
  }
  return hash >>> 0;
}

/** One FNV-1a step over a 32-bit value. */
function mix(hash: number, value: number): number {
  return Math.imul(hash ^ (value | 0), 0x01000193);
}

/**
 * The grid as it can be tiled: unchanged when its cells are valid, else with its cells
 * deduplicated and sorted by (y, z, x), with the TAE7913 problem (§9.5). `entity` names the grid.
 */
export function checkedKitGrid(
  entity: string,
  grid: ComponentData<typeof KitGrid>,
): { readonly grid: ComponentData<typeof KitGrid>; readonly problem: ToyArtError | null } {
  try {
    validateKitCells(entity, grid.cells);
    return { grid, problem: null };
  } catch (error) {
    if (!isToyArtError(error)) throw error;
    return { grid: { ...grid, cells: sortKitCells(grid.cells) }, problem: error };
  }
}

/** FNV-1a of a string as 8 hex digits. */
export function hashString(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
