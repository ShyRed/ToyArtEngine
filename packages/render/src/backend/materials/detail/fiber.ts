/**
 * Detail recipe `fiber` (paper, every Paper Cutout): fine anisotropic noise at 0.5–2 mm, ±0.02 L,
 * plus the cutout edge band (+0.04 L where the `edgeBand` attribute is 1) (M03 contract §6.4).
 *
 * @module
 */

import { DETAIL_AMPLITUDES, FIBER_EDGE_BAND_LIGHTNESS } from "../../../materials/detail_params.ts";
import type { Tsl } from "../../three_types.ts";
import { type DetailContext, type DetailOutput, detailSamplePosition } from "./detail_node.ts";

/** The fiber graph. */
export function fiberDetail(tsl: Tsl, context: DetailContext): DetailOutput {
  const { mx_noise_float, vec3 } = tsl;
  const p = detailSamplePosition(tsl, context);
  const fibers = mx_noise_float(vec3(p.x.mul(0.25), p.y.mul(4), p.z))
    .mul(context.strength)
    .mul(DETAIL_AMPLITUDES.fiber.albedoL);
  if (context.edgeBand === null) return { albedoL: fibers };
  return { albedoL: fibers.add(context.edgeBand.mul(FIBER_EDGE_BAND_LIGHTNESS)) };
}
