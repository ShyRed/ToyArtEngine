/**
 * Detail recipe `brush` (painted metal): stroke-aligned noise stretched along local X into 1 cm
 * bands, ±0.04 L and a 0.05 normal perturbation (M03 contract §6.4).
 *
 * @module
 */

import { DETAIL_AMPLITUDES } from "../../../materials/detail_params.ts";
import type { Tsl } from "../../three_types.ts";
import { type DetailContext, type DetailOutput, detailSamplePosition } from "./detail_node.ts";

/** The brush graph. */
export function brushDetail(tsl: Tsl, context: DetailContext): DetailOutput {
  const p = detailSamplePosition(tsl, context);
  const strokes = tsl.mx_noise_float(tsl.vec3(p.x.mul(0.05), p.y, p.z));
  return {
    albedoL: strokes.mul(context.strength).mul(DETAIL_AMPLITUDES.brush.albedoL),
    height: strokes.mul(context.strength).mul(DETAIL_AMPLITUDES.brush.normal)
      .div(context.frequency),
  };
}
