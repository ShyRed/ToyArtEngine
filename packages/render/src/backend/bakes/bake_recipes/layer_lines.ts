/**
 * Bake Recipe `layerLines` (clay, rocks; M21 §11.1): `features` sandstone strata per tile along v,
 * each band its own shade, soft grooves between bands and `breaks` (b) that kink the lines.
 *
 * @module
 */

import {
  type BakeGraphContext,
  type BakeGraphOutput,
  latticeHash,
  valueNoise,
  wrap,
} from "./bake_noise.ts";

/** The layer lines graph. */
export function layerLinesGraph(
  { tsl, uv, seed, b: breaks, features }: BakeGraphContext,
): BakeGraphOutput {
  const { floor, fract, smoothstep, vec2 } = tsl;
  const kink = valueNoise(tsl, vec2(uv.x.mul(3), uv.y.mul(1)), 3, 1, seed).sub(0.5);
  const y = uv.y.mul(features).add(kink.mul(breaks).mul(1.2));
  const band = wrap(tsl, floor(y), features);
  const f = fract(y);
  const shade = latticeHash(tsl, band, tsl.float(0), seed);
  const inside = smoothstep(0, 0.08, f).mul(smoothstep(1, 0.92, f));
  return {
    albedo: shade.sub(0.5).mul(0.5).sub(inside.oneMinus().mul(0.2)),
    height: inside.mul(0.6).add(shade.mul(0.4)),
    cavity: inside.mul(0.45).add(0.55),
  };
}
