import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { decodeGrassDensity } from "../../grass/grass_density.ts";
import { GRASS_TILE_M } from "../../grass/grass_types.ts";
import { QUALITY_LEVELS, qualitySettings } from "../../quality.ts";
import {
  GRASS_CARD_M2,
  grassBladeRange,
  type GrassFieldTiles,
  grassFieldTiles,
  GrassTilePlan,
  planGrassTiles,
} from "./grass_tiles.ts";

/** A full-density field of `size` m centred on the origin. */
function fullField(size: number, bladesPerM2 = 400): GrassFieldTiles {
  const field = { size: { x: size, y: size }, density: { cellM: 0.5, data: "" } };
  const decoded = decodeGrassDensity(field);
  if (!decoded.ok) throw new Error("decode");
  return grassFieldTiles(decoded.grid, 0, 0, field.size, bladesPerM2);
}

Deno.test("planGrassTiles: blades never exceed the Quality's budget (128 × 128 m, every Quality)", () => {
  const field = fullField(128);
  const plan = new GrassTilePlan(512);
  for (const level of QUALITY_LEVELS) {
    const quality = qualitySettings(level);
    planGrassTiles([field], { x: 0, z: 0 }, quality, plan);
    assert(plan.blades <= quality.grassBlades, `${level}: ${plan.blades} > ${quality.grassBlades}`);
    assert(plan.blades > quality.grassBlades * 0.5, `${level}: only ${plan.blades} blades`);
    let sum = 0;
    for (let i = 0; i < plan.count; i++) sum += plan.bladeCount[i];
    assertEquals(sum, plan.blades);
  }
});

Deno.test("planGrassTiles: nearest tiles first; blades inside the range, cards up to twice it", () => {
  const quality = qualitySettings("medium");
  const range = grassBladeRange(quality);
  const plan = planGrassTiles(
    [fullField(256, 20)],
    { x: 3, z: -5 },
    quality,
    new GrassTilePlan(2048),
  );
  let previous = -1;
  for (let k = 0; k < plan.count; k++) {
    const i = plan.order[k];
    assert(plan.distance[i] >= previous);
    previous = plan.distance[i];
    assert(plan.distance[i] <= 2 * range + 1e-3);
    if (plan.distance[i] <= range) assert(plan.bladeCount[i] > 0 && plan.cardCount[i] === 0);
    else assert(plan.bladeCount[i] === 0 && plan.cardCount[i] > 0);
  }
  const full = GRASS_TILE_M * GRASS_TILE_M / GRASS_CARD_M2;
  assertEquals(plan.cardCount[plan.order[plan.count - 1]], full);
});

Deno.test("planGrassTiles: cards fade out over the last 20 % of the card range", () => {
  const quality = qualitySettings("low");
  const range = grassBladeRange(quality);
  const plan = planGrassTiles(
    [fullField(256, 1)],
    { x: 0, z: 0 },
    quality,
    new GrassTilePlan(2048),
  );
  for (let i = 0; i < plan.count; i++) {
    const d = plan.distance[i];
    if (d <= 1.6 * range) assertEquals(plan.fade[i], 0);
    else assertAlmostEquals(plan.fade[i], (d - 1.6 * range) / (0.4 * range), 1e-5);
  }
});

Deno.test("planGrassTiles: blade tiles past the budget become cards (grass thins, never vanishes)", () => {
  const quality = { grassBlades: 1000, grassBladeRangeM: 40, drawDistanceScale: 1 };
  const plan = planGrassTiles([fullField(64)], { x: 0, z: 0 }, quality, new GrassTilePlan(64));
  assertEquals(plan.blades, 1000);
  let cardTilesInRange = 0;
  for (let i = 0; i < plan.count; i++) {
    if (plan.distance[i] <= 40 && plan.cardCount[i] > 0) cardTilesInRange++;
  }
  assert(cardTilesInRange > 0);
});

Deno.test("planGrassTiles: empty tiles draw nothing; coverage scales blades; capacity caps tiles", () => {
  const cells = new Uint8Array(32 * 32); // 16 × 16 m, cellM 0.5: only the −X half has grass
  for (let row = 0; row < 32; row++) cells.fill(255, row * 32, row * 32 + 16);
  const grid = { columns: 32, rows: 32, cellM: 0.5, cells };
  const field = grassFieldTiles(grid, 0, 0, { x: 16, y: 16 }, 100);
  assertEquals([...field.coverage], [1, 0, 1, 0]);
  const quality = qualitySettings("high");
  const plan = planGrassTiles([field], { x: 0, z: 0 }, quality, new GrassTilePlan(8));
  assertEquals(plan.count, 2);
  assertEquals(plan.blades, 2 * 64 * 100);
  const tiny = planGrassTiles([fullField(128)], { x: 0, z: 0 }, quality, new GrassTilePlan(3));
  assertEquals(tiny.count, 3);
});
