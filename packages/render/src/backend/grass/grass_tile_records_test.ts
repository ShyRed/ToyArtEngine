import { assert, assertEquals } from "@std/assert";
import { decodeGrassDensity } from "@toyart/procgen";
import { qualitySettings } from "../../quality.ts";
import {
  emptyGrassTileTexture,
  GRASS_DRAW_TILES,
  GRASS_MIN_COVERAGE,
  grassTileSlotOf,
  NO_TILE_START,
  writeGrassTileRecords,
} from "./grass_tile_records.ts";
import { grassFieldTiles, GrassTilePlan, planGrassTiles } from "./grass_tiles.ts";

function field(size: number, centreX = 0, bladesPerM2 = 400) {
  const extent = { x: size, y: size };
  const decoded = decodeGrassDensity({ size: extent, density: { cellM: 0.5, data: "" } });
  if (!decoded.ok) throw new Error("decode");
  return grassFieldTiles(decoded.grid, centreX, 0, extent, bladesPerM2);
}

Deno.test("writeGrassTileRecords: consecutive instances per tile; the binary search finds each tile", () => {
  const fields = [field(64)];
  const plan = planGrassTiles(
    fields,
    { x: 1, z: 2 },
    qualitySettings("high"),
    new GrassTilePlan(512),
  );
  const data = emptyGrassTileTexture();
  const blades = writeGrassTileRecords(plan, 0, fields[0], "blades", data);
  assertEquals(blades, plan.blades); // full coverage: one instance per planned blade
  let expectedFirst = 0;
  for (let slot = 0; slot < GRASS_DRAW_TILES; slot++) {
    const first = data[slot * 4 + 2];
    if (first === NO_TILE_START) break;
    assertEquals(first, expectedFirst);
    const count = data[(GRASS_DRAW_TILES + slot) * 4 + 3];
    assertEquals(grassTileSlotOf(data, "blades", first), slot);
    assertEquals(grassTileSlotOf(data, "blades", first + count - 1), slot);
    expectedFirst += count;
  }
  assertEquals(expectedFirst, blades);
  const cards = writeGrassTileRecords(plan, 0, fields[0], "cards", data);
  assertEquals(cards, plan.cards);
});

Deno.test("writeGrassTileRecords: only the field's own tiles; slots left over from a busier Frame are cleared", () => {
  const fields = [field(32, -40, 10), field(32, 40, 10)];
  const plan = new GrassTilePlan(512);
  const quality = { grassBlades: 150_000, grassBladeRangeM: 60, drawDistanceScale: 1 };
  const data = emptyGrassTileTexture();
  planGrassTiles(fields, { x: 40, z: 0 }, quality, plan);
  const before = writeGrassTileRecords(plan, 1, fields[1], "blades", data);
  assertEquals(before, 16 * 64 * 10);
  for (let slot = 0; slot < 16; slot++) assert(data[slot * 4] >= 0 && data[slot * 4] < 32);
  quality.grassBladeRangeM = 1;
  planGrassTiles(fields, { x: 40, z: 0 }, quality, plan);
  const after = writeGrassTileRecords(plan, 1, fields[1], "blades", data);
  assertEquals(after, 4 * 64 * 10); // the four tiles at the field's centre
  assertEquals(data[4 * 4 + 2], NO_TILE_START);
  assertEquals(data[15 * 4 + 2], NO_TILE_START);
});

Deno.test("writeGrassTileRecords: at ultra a meadow wider than the card ring draws every card tile, out to the fade", () => {
  const meadow = [field(400)];
  const plan = planGrassTiles(
    meadow,
    { x: 0, z: 0 },
    qualitySettings("ultra"),
    new GrassTilePlan(2048),
  );
  assert(plan.cards > 0);
  const data = emptyGrassTileTexture();
  writeGrassTileRecords(plan, 0, meadow[0], "blades", data);
  writeGrassTileRecords(plan, 0, meadow[0], "cards", data);
  assertEquals(plan.drawnCards, plan.cards, "no card tile is cut off by the draw's slots");
  assertEquals(plan.drawnBlades, plan.blades);
  let farthestFade = 0;
  for (let slot = 0; slot < GRASS_DRAW_TILES; slot++) {
    if (data[(2 * GRASS_DRAW_TILES + slot) * 4 + 2] === NO_TILE_START) break;
    farthestFade = data[(3 * GRASS_DRAW_TILES + slot) * 4 + 2];
  }
  assert(farthestFade > 0.5, `the farthest card tile is fading (${farthestFade})`);
});

Deno.test("writeGrassTileRecords: a sparse tile draws count / coverage instances, at most 1 / GRASS_MIN_COVERAGE ×", () => {
  const cells = new Uint8Array(16 * 16);
  cells.fill(128, 0, 16 * 8); // half the tile at half density: coverage ≈ 0.25
  cells[255] = 0;
  const tiles = grassFieldTiles(
    { columns: 16, rows: 16, cellM: 0.5, cells },
    0,
    0,
    { x: 8, y: 8 },
    100,
  );
  const plan = planGrassTiles(
    [tiles],
    { x: 0, z: 0 },
    qualitySettings("high"),
    new GrassTilePlan(4),
  );
  const data = emptyGrassTileTexture();
  const drawn = writeGrassTileRecords(plan, 0, tiles, "blades", data);
  assertEquals(drawn, Math.ceil(plan.blades / Math.max(tiles.coverage[0], GRASS_MIN_COVERAGE)));
});
