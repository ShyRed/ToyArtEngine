/**
 * Walkable grids (M16 contract §10.2, WLD-16): one grid of cells per Chunk (or per hand-authored
 * area), 0 blocked and 1–255 walkable (values above 1 are reserved for costs). Pure and three-free.
 *
 * @module
 */

import { CHUNK_SIZE_M, type ChunkKey } from "../chunks/chunk_key.ts";
import { navErrors } from "./nav_errors.ts";

/** A grid of walkable cells over the XZ plane. */
export interface WalkableGrid {
  /** World Position x of the grid's −x/−z corner (metres). */
  readonly originX: number;
  /** World Position z of the grid's −x/−z corner (metres). */
  readonly originZ: number;
  /** Cell edge length (metres). */
  readonly cellSize: number;
  /** Cells along x. */
  readonly width: number;
  /** Cells along z. */
  readonly depth: number;
  /** width × depth cells, row-major (x fastest); 0 blocked, ≥ 1 walkable (cost). */
  readonly cells: Uint8Array;
  /**
   * Metres along x and z from the origin that this grid answers for (omitted: the whole grid).
   * Nav Map lookups ignore cells that start at or past it. Chunk grids set it to the Chunk size
   * (64 m): with `ceil(64000 / cellSizeMm)` cells per side, a cell size that does not divide 64 m
   * leaves an overhanging last column and row that belong to the neighbouring Chunk.
   */
  readonly extent?: number;
}

/** Options of {@link createWalkableGrid}. */
export interface WalkableGridOptions {
  readonly originX: number;
  readonly originZ: number;
  readonly cellSize: number;
  readonly width: number;
  readonly depth: number;
  /** Initial value of every cell: 1 walkable (default) or 0 blocked. */
  readonly fill?: 0 | 1;
}

/** A new grid with every cell set to `fill` (default 1). TAE7601 for invalid dimensions. */
export function createWalkableGrid(options: WalkableGridOptions): WalkableGrid {
  checkDimensions(options.cellSize, options.width, options.depth);
  if (!Number.isFinite(options.originX) || !Number.isFinite(options.originZ)) {
    throw navErrors.navGridMismatch({ problem: "the origin must be finite" });
  }
  const cells = new Uint8Array(options.width * options.depth);
  cells.fill(options.fill ?? 1);
  return {
    originX: options.originX,
    originZ: options.originZ,
    cellSize: options.cellSize,
    width: options.width,
    depth: options.depth,
    cells,
  };
}

/**
 * The grid of one Chunk's Walkable Data (`walkable@1`, Critical Data tag 203): the origin is the
 * Chunk's −x/−z corner, the cell size `cellSizeMm / 1000`, the {@link WalkableGrid.extent} the Chunk
 * size, so an overhanging last column and row never shadow the next Chunk's cells. The cells are
 * used as given (not copied).
 * TAE7601 when `cells` does not hold width × depth values.
 */
export function walkableGridFromCritical(
  data: {
    readonly cellSizeMm: number;
    readonly width: number;
    readonly depth: number;
    readonly cells: Uint8Array;
  },
  chunk: ChunkKey,
): WalkableGrid {
  const cellSize = data.cellSizeMm / 1000;
  checkDimensions(cellSize, data.width, data.depth);
  if (data.cells.length !== data.width * data.depth) {
    throw navErrors.navGridMismatch({
      problem: `${data.cells.length} cells for a ${data.width} × ${data.depth} grid`,
    });
  }
  return {
    originX: chunk.x * CHUNK_SIZE_M,
    originZ: chunk.z * CHUNK_SIZE_M,
    cellSize,
    width: data.width,
    depth: data.depth,
    cells: data.cells,
    extent: CHUNK_SIZE_M,
  };
}

function checkDimensions(cellSize: number, width: number, depth: number): void {
  if (!Number.isFinite(cellSize) || cellSize <= 0) {
    throw navErrors.navGridMismatch({ problem: `cell size ${cellSize} is not positive` });
  }
  if (!Number.isInteger(width) || width < 1 || !Number.isInteger(depth) || depth < 1) {
    throw navErrors.navGridMismatch({
      problem: `dimensions ${width} × ${depth} are not positive integers`,
    });
  }
}
