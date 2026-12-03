/**
 * Detail recipe `fuzz` (felt): high-frequency value noise with sparse lighter fiber flecks (3 %
 * coverage, 1–3 mm), ±0.04 L and a 0.15 normal perturbation, plus the low-frequency world-space
 * variation of the felt recipe in diorama.md, step 1 (noise at 3 m: ±0.04 L, ±6° hue) (§6.4).
 * The world-space variation is periodic on the Floating Origin tile (M13 §6.4, `periodic.ts`).
 *
 * @module
 */

import {
  DETAIL_AMPLITUDES,
  FELT_VARIATION,
  FELT_VARIATION_SCALE_M,
} from "../../../materials/detail_params.ts";
import type { Tsl } from "../../three_types.ts";
import { periodicNoise } from "../periodic.ts";
import { type DetailContext, type DetailOutput, detailSamplePosition } from "./detail_node.ts";

/** The fuzz graph. */
export function fuzzDetail(tsl: Tsl, context: DetailContext): DetailOutput {
  const { floor, mx_cell_noise_float, mx_noise_float, step } = tsl;
  const p = detailSamplePosition(tsl, context);
  const fine = mx_noise_float(p);
  const flecks = step(0.97, mx_cell_noise_float(floor(p.mul(0.5))));
  const fibers = fine.mul(0.6).add(flecks.mul(0.8)).clamp(-1, 1)
    .mul(context.strength)
    .mul(DETAIL_AMPLITUDES.fuzz.albedoL);
  const frequency = 1 / FELT_VARIATION_SCALE_M;
  const broad = periodicNoise(tsl, context.worldPosition, frequency, context.seed);
  const broadHue = periodicNoise(tsl, context.worldPosition, frequency, context.seed.add(31.7));
  return {
    albedoL: fibers.add(broad.mul(context.strength).mul(FELT_VARIATION.lightness)),
    hueDeg: broadHue.mul(context.strength).mul(FELT_VARIATION.hueDeg),
    height: fine.mul(context.strength).mul(DETAIL_AMPLITUDES.fuzz.normal).div(context.frequency),
  };
}
