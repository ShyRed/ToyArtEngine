import { assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import { findOutput, layoutCellAt, terrainHeightAt } from "./critical_accessors.ts";
import {
  type CriticalChunk,
  criticalDataKey,
  LAYOUT_CELL,
  type LayoutGrid,
  type TerrainField,
} from "./critical_types.ts";

/** 3 × 3 samples (32 m spacing); height = x/32 + 10 · z/32 at the samples. */
function terrain(): TerrainField {
  const heights = new Float32Array(9);
  for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) heights[z * 3 + x] = x + 10 * z;
  return { samples: 3, heights, materials: new Uint8Array(9), materialNames: ["grass"] };
}

Deno.test("terrainHeightAt returns the samples at grid points (z rows, x columns)", () => {
  const field = terrain();
  assertEquals(terrainHeightAt(field, 0, 0), 0);
  assertEquals(terrainHeightAt(field, 32, 0), 1);
  assertEquals(terrainHeightAt(field, 0, 32), 10);
  assertEquals(terrainHeightAt(field, 64, 64), 22);
});

Deno.test("terrainHeightAt interpolates bilinearly between samples", () => {
  const field = terrain();
  assertAlmostEquals(terrainHeightAt(field, 16, 0), 0.5, 1e-6);
  assertAlmostEquals(terrainHeightAt(field, 0, 16), 5, 1e-6);
  assertAlmostEquals(terrainHeightAt(field, 48, 48), 16.5, 1e-6);
});

Deno.test("terrainHeightAt clamps positions outside the Chunk to the edge samples", () => {
  const field = terrain();
  assertEquals(terrainHeightAt(field, -5, -5), 0);
  assertEquals(terrainHeightAt(field, 100, 0), 2);
  assertEquals(terrainHeightAt(field, Number.NaN, 64), 20);
});

function layout(): LayoutGrid {
  // 2 columns × 2 rows of 2 m at origin (10, 20): floor, wall / corridor, door.
  return {
    cellSize: 2,
    columns: 2,
    rows: 2,
    origin: { x: 10, z: 20 },
    floorY: 0,
    wallHeight: 2.5,
    cells: Uint8Array.of(LAYOUT_CELL.floor, LAYOUT_CELL.wall, LAYOUT_CELL.corridor, 4),
    rooms: [],
    floorKit: "kit.stone-path",
    wallKit: "kit.hedge",
  };
}

Deno.test("layoutCellAt reads row-major cells and returns empty outside the grid", () => {
  const grid = layout();
  assertEquals(layoutCellAt(grid, 10.5, 20.5), LAYOUT_CELL.floor);
  assertEquals(layoutCellAt(grid, 12.5, 20.5), LAYOUT_CELL.wall);
  assertEquals(layoutCellAt(grid, 10.5, 22.5), LAYOUT_CELL.corridor);
  assertEquals(layoutCellAt(grid, 13.9, 23.9), LAYOUT_CELL.door);
  assertEquals(layoutCellAt(grid, 9.9, 20.5), LAYOUT_CELL.empty);
  assertEquals(layoutCellAt(grid, 14, 20.5), LAYOUT_CELL.empty);
  assertEquals(layoutCellAt(grid, 10.5, 24), LAYOUT_CELL.empty);
});

Deno.test("findOutput returns the first output of a kind in step order", () => {
  const field = terrain();
  const second = terrain();
  const chunk: CriticalChunk = {
    worldId: "",
    level: "level.test",
    chunk: { x: 0, z: 0 },
    revision: 1,
    recipe: "yard.sample",
    outputs: [
      {
        stepId: "maze",
        generator: "layout",
        generatorVersion: 1,
        seed: 1,
        output: { kind: "layout", data: layout() },
      },
      {
        stepId: "a",
        generator: "terrain",
        generatorVersion: 1,
        seed: 2,
        output: { kind: "terrain", data: field },
      },
      {
        stepId: "b",
        generator: "terrain",
        generatorVersion: 1,
        seed: 3,
        output: { kind: "terrain", data: second },
      },
    ],
  };
  assertStrictEquals(findOutput(chunk, "terrain")?.data, field);
  assertEquals(findOutput(chunk, "layout")?.data.columns, 2);
  assertEquals(findOutput(chunk, "placements"), undefined);
});

Deno.test("criticalDataKey names the criticalData Resource", () => {
  assertEquals(criticalDataKey, "criticalData");
});
