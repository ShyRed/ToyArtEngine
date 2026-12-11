import { assert, assertEquals } from "@std/assert";
import { decodeGrassDensity } from "@toyart/procgen";
import { qualitySettings } from "../../quality.ts";
import { writeFrustumPlanes } from "../skinning/animation_lod.ts";
import { GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";
import {
  boxInFrustum,
  cullGrassTiles,
  type GrassCullField,
  GrassTileHeights,
  updateGrassTileHeights,
} from "./grass_tile_culling.ts";
import { emptyGrassTileTexture, GRASS_DRAW_TILES, NO_TILE_START } from "./grass_tile_records.ts";
import { writeGrassTileRecords } from "./grass_tile_records.ts";
import {
  type GrassFieldTiles,
  grassFieldTiles,
  GrassTilePlan,
  planGrassTiles,
} from "./grass_tiles.ts";

const ORIGIN = { x: 0, y: 0, z: 0 };

/** A full-density 64 m field centred on the origin with ground heights from `height(x, z)`. */
function field(height: (x: number, z: number) => number = () => 0): {
  tiles: GrassFieldTiles;
  source: GrassCullField;
} {
  const size = { x: 64, y: 64 };
  const decoded = decodeGrassDensity({ size, density: { cellM: 0.5, data: "" } });
  if (!decoded.ok) throw new Error("decode");
  const heights = new Float32Array(GRASS_HEIGHT_SAMPLES * GRASS_HEIGHT_SAMPLES);
  const last = GRASS_HEIGHT_SAMPLES - 1;
  for (let row = 0; row < GRASS_HEIGHT_SAMPLES; row++) {
    for (let column = 0; column < GRASS_HEIGHT_SAMPLES; column++) {
      heights[row * GRASS_HEIGHT_SAMPLES + column] = height(
        (column / last) * size.x,
        (row / last) * size.y,
      );
    }
  }
  return {
    tiles: grassFieldTiles(decoded.grid, 0, 0, size, 400),
    source: {
      centre: { x: 0, y: 0, z: 0 },
      size,
      heights,
      heightsVersion: 0,
      params: { bladeHeight: 0.18 },
    },
  };
}

/** A view-projection (column-major) of a camera at `eye` looking along +Z, 60° vertical FOV. */
function lookAlongZ(eye: { x: number; y: number; z: number }): Float64Array {
  const f = 1 / Math.tan(Math.PI / 6);
  const aspect = 16 / 9;
  const near = 0.1;
  const far = 500;
  // View: camera looks down its −Z; turning 180° about Y makes world +Z the view direction.
  const view = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, eye.x, -eye.y, eye.z, 1];
  const projection = [
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) / (near - far),
    -1,
    0,
    0,
    (2 * far * near) / (near - far),
    0,
  ];
  const out = new Float64Array(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += projection[k * 4 + row] * view[column * 4 + k];
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

Deno.test("updateGrassTileHeights: each tile spans the ground heights under it, recomputed on a new version", () => {
  const { tiles, source } = field((x) => x / 8); // 0 m at the −X edge … 8 m at the +X edge
  const heights = updateGrassTileHeights(new GrassTileHeights(64), tiles, source);
  assertEquals(heights.minY[0], 0);
  assertEquals(heights.maxY[0], 1);
  assertEquals(heights.minY[7], 7);
  assertEquals(heights.maxY[7], 8);
  source.heights.fill(3);
  updateGrassTileHeights(heights, tiles, source);
  assertEquals(heights.maxY[7], 8); // same version: kept
  (source as { heightsVersion: number }).heightsVersion++;
  updateGrassTileHeights(heights, tiles, source);
  assertEquals(heights.minY[7], 3);
  assertEquals(heights.maxY[7], 3);
});

Deno.test("boxInFrustum: a box is out only when wholly outside one plane", () => {
  const planes = new Float64Array([0, 0, 1, 0]); // inside where z ≥ 0
  assert(boxInFrustum(planes, new Float64Array([0, 0, 1, 1, 1, 2])));
  assert(boxInFrustum(planes, new Float64Array([0, 0, -1, 1, 1, 0.5]))); // straddles
  assert(!boxInFrustum(planes, new Float64Array([0, 0, -3, 1, 1, -1])));
});

Deno.test("cullGrassTiles: tiles behind the camera are not drawn; tiles in view keep their records", () => {
  const { tiles, source } = field();
  const planes = new Float64Array(20);
  writeFrustumPlanes(lookAlongZ({ x: 0, y: 2, z: 0 }), planes);
  const plan = planGrassTiles(
    [tiles],
    { x: 0, z: 0 },
    qualitySettings("high"),
    new GrassTilePlan(256),
  );
  const unculled = emptyGrassTileTexture();
  const allBlades = writeGrassTileRecords(plan, 0, tiles, "blades", unculled);
  const allCards = writeGrassTileRecords(plan, 0, tiles, "cards", unculled);
  const planned = { blades: plan.blades, cards: plan.cards };

  const heights = updateGrassTileHeights(new GrassTileHeights(64), tiles, source);
  cullGrassTiles(plan, 0, tiles, heights, source, planes, ORIGIN);
  plan.drawnBlades = plan.drawnCards = 0;
  const culled = emptyGrassTileTexture();
  const blades = writeGrassTileRecords(plan, 0, tiles, "blades", culled);
  const cards = writeGrassTileRecords(plan, 0, tiles, "cards", culled);

  assertEquals({ blades: plan.blades, cards: plan.cards }, planned); // the plan is unchanged
  assert(blades > 0 && blades < allBlades * 0.75, `${blades} of ${allBlades} blades`);
  assert(cards > 0 && cards < allCards * 0.75, `${cards} of ${allCards} cards`);
  for (let i = 0; i < plan.count; i++) {
    const behind = plan.originZ[i] + plan.depth[i] < -1; // wholly behind, past the margin
    if (behind) assertEquals(plan.visible[i], 0, `tile ${plan.column[i]},${plan.row[i]}`);
    if (plan.originZ[i] >= 0 && Math.abs(plan.originX[i]) < plan.originZ[i] * 0.5) {
      assertEquals(plan.visible[i], 1, `tile ${plan.column[i]},${plan.row[i]}`);
    }
  }
  // Every tile drawn keeps its key and its instance count (the same blades, seeded by the key).
  const records = (data: Float32Array, row: number) => {
    const out = new Map<number, number>();
    for (let slot = 0; slot < GRASS_DRAW_TILES; slot++) {
      const a = (row * GRASS_DRAW_TILES + slot) * 4;
      if (data[a + 2] === NO_TILE_START) break;
      out.set(data[a + 3], data[((row + 1) * GRASS_DRAW_TILES + slot) * 4 + 3]);
    }
    return out;
  };
  for (const row of [0, 2]) {
    const all = records(unculled, row);
    for (const [key, count] of records(culled, row)) assertEquals(all.get(key), count);
  }
});

Deno.test("cullGrassTiles: a tile below the view is culled only when its tallest blade is too", () => {
  // The camera looks along +Z from 2 m up; a tile on a 40 m deep pit under the view is out.
  const pit = field((_, z) => (z > 40 ? -40 : 0));
  const planes = new Float64Array(20);
  writeFrustumPlanes(lookAlongZ({ x: 0, y: 2, z: -32 }), planes);
  const plan = planGrassTiles(
    [pit.tiles],
    { x: 0, z: -32 },
    { grassBlades: 1_000, grassBladeRangeM: 60, drawDistanceScale: 1 },
    new GrassTilePlan(256),
  );
  const heights = updateGrassTileHeights(new GrassTileHeights(64), pit.tiles, pit.source);
  cullGrassTiles(plan, 0, pit.tiles, heights, pit.source, planes, ORIGIN);
  let pitTiles = 0;
  for (let i = 0; i < plan.count; i++) {
    if (plan.row[i] < 6 || plan.column[i] < 3 || plan.column[i] > 4) continue;
    pitTiles++;
    assertEquals(plan.visible[i], 0, `tile ${plan.column[i]},${plan.row[i]}`);
  }
  assert(pitTiles > 0);
});
