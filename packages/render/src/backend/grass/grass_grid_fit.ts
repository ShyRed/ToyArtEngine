/**
 * Density grids that fit a texture (REN-38; M21 contract §12.1): a Grass Field's density grid is
 * uploaded as one texture of `columns × rows` texels, so a grid wider than
 * {@link GRASS_MAX_GRID_EDGE} cells on a side (a large field with a small `cellM`) is decoded at a
 * coarser cell instead: the cell edge grows by a whole factor until both sides fit, and a painted
 * grid keeps the first cell of each block. A full grid (`data: ""`) is never allocated at its
 * authored size. Pure and three-free.
 *
 * @module
 */

import {
  decodeGrassDensity,
  type GrassDensityDecode,
  type GrassDensityGrid,
  type GrassDensitySource,
  grassGridSize,
} from "@toyart/procgen";

/**
 * Most density cells per grid side: the 2D texture size WebGL2 devices commonly support (WebGPU
 * guarantees 8192).
 */
export const GRASS_MAX_GRID_EDGE = 4096;

/**
 * Decodes a field's density grid (`decodeGrassDensity`), coarsened to at most `maxEdge` cells per
 * side. A grid that does not decode at its authored size stays `ok: false` (TAE2025).
 */
export function decodeFittedGrassDensity(
  source: GrassDensitySource,
  maxEdge: number = GRASS_MAX_GRID_EDGE,
): GrassDensityDecode {
  const { columns, rows } = grassGridSize(source.size, source.density.cellM);
  const factor = Math.ceil(Math.max(columns, rows) / maxEdge);
  if (factor <= 1) return decodeGrassDensity(source);
  if (source.density.data === "") {
    const cellM = source.density.cellM * factor;
    return decodeGrassDensity({ size: source.size, density: { cellM, data: "" } });
  }
  const decoded = decodeGrassDensity(source);
  if (!decoded.ok) return decoded;
  return { ok: true, grid: coarsenGrid(decoded.grid, factor) };
}

/** `grid` with cells `factor` times larger: each keeps the first cell of its block. */
function coarsenGrid(grid: GrassDensityGrid, factor: number): GrassDensityGrid {
  const columns = Math.ceil(grid.columns / factor);
  const rows = Math.ceil(grid.rows / factor);
  const cells = new Uint8Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      cells[row * columns + column] = grid.cells[row * factor * grid.columns + column * factor];
    }
  }
  return { columns, rows, cellM: grid.cellM * factor, cells };
}
