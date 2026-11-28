/**
 * Detail recipe `weave` (fabric): a sine cross-hatch with 4–10 mm cells, ±0.03 L and a 0.12 normal
 * perturbation (M03 contract §6.4).
 *
 * @module
 */

import { DETAIL_AMPLITUDES } from "../../../materials/detail_params.ts";
import type { Tsl } from "../../three_types.ts";
import { type DetailContext, type DetailOutput, detailSamplePosition } from "./detail_node.ts";

/** The weave graph. */
export function weaveDetail(tsl: Tsl, context: DetailContext): DetailOutput {
  const { sin } = tsl;
  const p = detailSamplePosition(tsl, context).mul(2 * Math.PI);
  const hatch = sin(p.x.add(p.z)).mul(sin(p.y.add(p.z.mul(0.5))));
  return {
    albedoL: hatch.mul(context.strength).mul(DETAIL_AMPLITUDES.weave.albedoL),
    height: hatch.mul(context.strength).mul(DETAIL_AMPLITUDES.weave.normal).div(context.frequency),
  };
}
