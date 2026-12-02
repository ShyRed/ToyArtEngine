/**
 * Pure helpers over decoded Critical Data (M12 contract §11.1), shared by procgen, physics, render
 * and engine so every reader samples terrain and layouts the same way.
 *
 * @module
 */

import {
  CRITICAL_CHUNK_SIZE_M,
  type CriticalChunk,
  type CriticalOutputData,
  LAYOUT_CELL,
  type LayoutGrid,
  type TerrainField,
} from "./critical_types.ts";

/**
 * Bilinear terrain height in metres at Chunk-local (`localX`, `localZ`) metres. Sample (0, 0) is
 * the Chunk's min corner; positions outside `[0, 64]` clamp to the nearest edge sample.
 */
export function terrainHeightAt(terrain: TerrainField, localX: number, localZ: number): number {
  const last = terrain.samples - 1;
  const spacing = CRITICAL_CHUNK_SIZE_M / last;
  const gx = clampTo(localX / spacing, last);
  const gz = clampTo(localZ / spacing, last);
  const x0 = Math.min(Math.floor(gx), last - 1);
  const z0 = Math.min(Math.floor(gz), last - 1);
  const fx = gx - x0;
  const fz = gz - z0;
  const heights = terrain.heights;
  const row0 = z0 * terrain.samples;
  const row1 = row0 + terrain.samples;
  const h00 = heights[row0 + x0];
  const h10 = heights[row0 + x0 + 1];
  const h01 = heights[row1 + x0];
  const h11 = heights[row1 + x0 + 1];
  const near = h00 + (h10 - h00) * fx;
  const far = h01 + (h11 - h01) * fx;
  return near + (far - near) * fz;
}

/**
 * The {@link LAYOUT_CELL} value at Chunk-local (`localX`, `localZ`) metres; `LAYOUT_CELL.empty`
 * outside the grid. A point on a shared cell edge belongs to the cell with the larger index.
 */
export function layoutCellAt(layout: LayoutGrid, localX: number, localZ: number): number {
  const column = Math.floor((localX - layout.origin.x) / layout.cellSize);
  const row = Math.floor((localZ - layout.origin.z) / layout.cellSize);
  if (column < 0 || row < 0 || column >= layout.columns || row >= layout.rows) {
    return LAYOUT_CELL.empty;
  }
  return layout.cells[row * layout.columns + column];
}

/** The first output of `kind` in step order, or undefined. */
export function findOutput<K extends CriticalOutputData["kind"]>(
  chunk: CriticalChunk,
  kind: K,
): Extract<CriticalOutputData, { kind: K }> | undefined {
  for (const step of chunk.outputs) {
    if (step.output.kind === kind) return step.output as Extract<CriticalOutputData, { kind: K }>;
  }
  return undefined;
}

function clampTo(value: number, max: number): number {
  if (!(value > 0)) return 0;
  return value > max ? max : value;
}
