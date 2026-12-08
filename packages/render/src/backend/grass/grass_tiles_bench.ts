/**
 * Bench of Grass Field tile planning (M21 contract §12.3, REN-38): `planGrassTiles` over a
 * full-density 128 × 128 m field at each Quality, the view walking across it. The setup asserts
 * that no Quality plans more blades than its `grassBlades` budget, so `bench:check` fails on a
 * budget regression as well as on a slowdown. Run with `deno task bench`.
 *
 * @module
 */

import { decodeGrassDensity } from "../../grass/grass_density.ts";
import { QUALITY_LEVELS, qualitySettings } from "../../quality.ts";
import { grassFieldTiles, GrassTilePlan, planGrassTiles } from "./grass_tiles.ts";

const size = { x: 128, y: 128 };
const decoded = decodeGrassDensity({ size, density: { cellM: 0.5, data: "" } });
if (!decoded.ok) throw new Error("the bench field does not decode");
const fields = [grassFieldTiles(decoded.grid, 0, 0, size, 400)];
const plan = new GrassTilePlan(1024);
const view = { x: 0, z: 0 };

for (const level of QUALITY_LEVELS) {
  const quality = qualitySettings(level);
  planGrassTiles(fields, view, quality, plan);
  if (plan.blades > quality.grassBlades) {
    throw new Error(`grass at ${level}: ${plan.blades} blades > the budget ${quality.grassBlades}`);
  }
}

for (const level of QUALITY_LEVELS) {
  const quality = qualitySettings(level);
  let step = 0;
  Deno.bench(`planGrassTiles 128 × 128 m (${level})`, () => {
    step = (step + 1) % 64;
    view.x = step - 32;
    view.z = 16 - step / 2;
    planGrassTiles(fields, view, quality, plan);
  });
}
