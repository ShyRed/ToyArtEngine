/**
 * Implicit Open World Grass Fields (REN-38; M21 contract §12.2): every Chunk built at full detail
 * gets a field over its terrain, with no Component, whose density is the terrain's `grass`
 * material weight and whose ground is the terrain itself. Pure and three-free.
 *
 * @module
 */

import type { TerrainField } from "@toyart/core";
import type { GrassDensityGrid } from "../../grass/grass_density.ts";
import { type GrassGroundSampler, terrainHeightAt } from "./grass_heights.ts";

/** Edge of an Open World Chunk, m. */
export const OPEN_WORLD_CHUNK_M = 64;

/** The terrain material name that grows grass. */
export const GRASS_MATERIAL = "grass";

/**
 * The density grid of a Chunk's terrain: one cell between each 2 × 2 terrain samples, whose
 * density is the share of those four samples whose material is {@link GRASS_MATERIAL}. Null when
 * the terrain has no grass material (the Chunk gets no field).
 */
export function terrainGrassGrid(terrain: TerrainField): GrassDensityGrid | null {
  const grass = terrain.materialNames.indexOf(GRASS_MATERIAL);
  if (grass < 0 || terrain.samples < 2) return null;
  const samples = terrain.samples;
  const columns = samples - 1;
  const cells = new Uint8Array(columns * columns);
  let any = false;
  for (let row = 0; row < columns; row++) {
    for (let column = 0; column < columns; column++) {
      const at = (dx: number, dz: number) =>
        terrain.materials[(row + dz) * samples + column + dx] === grass ? 1 : 0;
      const share = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4;
      cells[row * columns + column] = Math.round(share * 255);
      if (share > 0) any = true;
    }
  }
  if (!any) return null;
  return { columns, rows: columns, cellM: OPEN_WORLD_CHUNK_M / columns, cells };
}

/** The ground of a Chunk's terrain for a field covering the Chunk (heights are absolute). */
export function terrainGroundSampler(terrain: TerrainField): GrassGroundSampler {
  const spacing = OPEN_WORLD_CHUNK_M / (terrain.samples - 1);
  return (x, z) => terrainHeightAt(terrain.heights, terrain.samples, spacing, x, z);
}
