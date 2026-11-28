/**
 * Detail recipe `speckle` (vinyl, glossy plastic, ceramic): sparse 3–8 mm dots from a cellular
 * threshold of 0.92, ±0.03 L, plus glaze pooling that darkens the bottom third by
 * `0.05 · glazePooling` (M03 contract §6.4).
 *
 * @module
 */

import { DETAIL_AMPLITUDES, GLAZE_POOLING_LIGHTNESS } from "../../../materials/detail_params.ts";
import type { Tsl } from "../../three_types.ts";
import { type DetailContext, type DetailOutput, detailSamplePosition } from "./detail_node.ts";

/** The speckle graph. */
export function speckleDetail(tsl: Tsl, context: DetailContext): DetailOutput {
  const { floor, mx_cell_noise_float, mx_worley_noise_float, select, smoothstep, step, vec3 } = tsl;
  const p = detailSamplePosition(tsl, context);
  const cell = floor(p);
  const dots = step(0.92, mx_cell_noise_float(cell)).mul(
    smoothstep(0.3, 0.12, mx_worley_noise_float(p)),
  );
  const sign = select(mx_cell_noise_float(cell.add(vec3(17))).lessThan(0.5), -1, 1);
  const speckle = dots.mul(sign).mul(context.strength).mul(DETAIL_AMPLITUDES.speckle.albedoL);
  const pooling = smoothstep(0.35, 0, context.height01)
    .mul(context.glazePooling)
    .mul(-GLAZE_POOLING_LIGHTNESS);
  return { albedoL: speckle.add(pooling) };
}
