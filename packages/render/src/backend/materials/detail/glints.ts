/**
 * Detail recipe `glints` (collectible, glass marble): a per-cell hash over 1–2 cm cells; 2 % of the
 * cells twinkle with the view direction and `toyart_tickTime`, emitting 0.5–1.5 × the base color
 * into the emissive output, so glints bloom (M03 contract §6.4; U6: Tick time only).
 *
 * @module
 */

import { DETAIL_AMPLITUDES } from "../../../materials/detail_params.ts";
import type { Tsl } from "../../three_types.ts";
import { type DetailContext, type DetailOutput, detailSamplePosition } from "./detail_node.ts";

/** The glints graph. */
export function glintsDetail(tsl: Tsl, context: DetailContext): DetailOutput {
  const { dot, floor, fract, max, mix, mx_cell_noise_float, sin, step, vec3 } = tsl;
  const cell = floor(detailSamplePosition(tsl, context));
  const hash = mx_cell_noise_float(cell);
  const twinkles = step(0.98, hash);
  const [low, high] = DETAIL_AMPLITUDES.glints.emissive;
  const level = mix(low, high, fract(hash.mul(37)));
  const phase = hash.mul(50).add(dot(context.viewDir, vec3(3, 5, 7)));
  const flash = max(sin(context.tickTime.mul(hash.mul(4).add(2)).add(phase)), 0);
  return { emissive: twinkles.mul(level).mul(flash).mul(context.strength) };
}
