import { assertAlmostEquals, assertEquals } from "@std/assert";
import type { TerrainField } from "@toyart/core";
import { fillGrassHeights, GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";
import { OPEN_WORLD_CHUNK_M, terrainGrassGrid, terrainGroundSampler } from "./open_world_grass.ts";

/** A 5 × 5 terrain sloping along x (1 m per 16 m), grass on the −X half (columns 0–1). */
function terrain(materialNames = ["sand", "grass"]): TerrainField {
  const samples = 5;
  const heights = new Float32Array(samples * samples);
  const materials = new Uint8Array(samples * samples);
  for (let row = 0; row < samples; row++) {
    for (let column = 0; column < samples; column++) {
      heights[row * samples + column] = column;
      materials[row * samples + column] = column <= 1 ? 1 : 0;
    }
  }
  return { samples, heights, materials, materialNames };
}

Deno.test("terrainGrassGrid: the grass share of each cell's four samples; none without grass", () => {
  const grid = terrainGrassGrid(terrain());
  if (grid === null) throw new Error("no grid");
  assertEquals([grid.columns, grid.rows, grid.cellM], [4, 4, OPEN_WORLD_CHUNK_M / 4]);
  assertEquals([...grid.cells.subarray(0, 4)], [255, 128, 0, 0]);
  assertEquals(terrainGrassGrid(terrain(["sand", "soil"])), null);
});

Deno.test("terrainGroundSampler: bilinear heights; the field's height grid follows the slope", () => {
  const sampler = terrainGroundSampler(terrain());
  assertAlmostEquals(sampler(8, 30) ?? NaN, 0.5, 1e-6);
  assertAlmostEquals(sampler(64, 0) ?? NaN, 4, 1e-6);
  const heights = fillGrassHeights(
    new Float32Array(GRASS_HEIGHT_SAMPLES ** 2),
    { x: 64, y: 64 },
    sampler,
  );
  assertAlmostEquals(heights[GRASS_HEIGHT_SAMPLES - 1], 4, 1e-6);
  assertAlmostEquals(heights[16], 2, 1e-6);
});
