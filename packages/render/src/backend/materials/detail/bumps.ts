/**
 * Detail recipe `bumps` (clay): 2-octave simplex at 2–5 cm as a normal perturbation of strength
 * 0.08, no albedo change (M03 contract §6.4).
 *
 * @module
 */

import { DETAIL_AMPLITUDES } from "../../../materials/detail_params.ts";
import type { Tsl } from "../../three_types.ts";
import { type DetailContext, type DetailOutput, detailSamplePosition } from "./detail_node.ts";

/** Fixed octave count (a constant: the graph never changes with style). */
const OCTAVES = 2;

/** The bumps graph. */
export function bumpsDetail(tsl: Tsl, context: DetailContext): DetailOutput {
  const p = detailSamplePosition(tsl, context);
  const noise = tsl.mx_fractal_noise_float(p, tsl.int(OCTAVES), 2, 0.5);
  return {
    height: noise.mul(context.strength).mul(DETAIL_AMPLITUDES.bumps.normal).div(context.frequency),
  };
}
