/**
 * Detail recipe `grain` (wood): simplex stretched 1:8 along local X, turned into soft bands,
 * 1.5–4 cm, ±0.05 L and a 0.04 normal perturbation (M03 contract §6.4).
 *
 * @module
 */

import { DETAIL_AMPLITUDES } from "../../../materials/detail_params.ts";
import type { Tsl } from "../../three_types.ts";
import { type DetailContext, type DetailOutput, detailSamplePosition } from "./detail_node.ts";

/** The grain graph. */
export function grainDetail(tsl: Tsl, context: DetailContext): DetailOutput {
  const { mx_noise_float, sin, smoothstep, vec3 } = tsl;
  const p = detailSamplePosition(tsl, context);
  const stretched = mx_noise_float(vec3(p.x.mul(0.125), p.y, p.z));
  const bands = smoothstep(-0.25, 0.25, sin(stretched.mul(9))).mul(2).sub(1);
  return {
    albedoL: bands.mul(context.strength).mul(DETAIL_AMPLITUDES.grain.albedoL),
    height: bands.mul(context.strength).mul(DETAIL_AMPLITUDES.grain.normal).div(context.frequency),
  };
}
