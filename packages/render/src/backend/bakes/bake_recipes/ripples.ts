/**
 * Bake Recipe `ripples` (sand; M21 §11.1): `features` long wind ripples per tile across u, gently
 * meandering, with crests sharpened by `sharpness` (b) and lighter on top.
 *
 * @module
 */

import { type BakeGraphContext, type BakeGraphOutput, valueNoise } from "./bake_noise.ts";

/** The ripples graph. */
export function ripplesGraph(
  { tsl, uv, seed, b: sharpness, features }: BakeGraphContext,
): BakeGraphOutput {
  const { cos, fract, pow } = tsl;
  const meander = valueNoise(tsl, uv.mul(2), 2, 2, seed).sub(0.5).mul(1.2);
  const phase = fract(uv.x.mul(features).add(meander));
  const wave = cos(phase.mul(2 * Math.PI)).mul(-0.5).add(0.5); // 0 trough … 1 crest
  const crest = pow(wave, sharpness.mul(2).add(1));
  return {
    albedo: crest.sub(0.5).mul(0.3),
    height: crest,
    cavity: crest.oneMinus().mul(-0.25).add(1),
  };
}
