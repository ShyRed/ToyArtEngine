/**
 * Bake Recipe `speckle` (vinyl, glossyPlastic, paintedMetal; M21 §11.1): small light and dark
 * flecks, `features` noise cells per tile, as many as `density` (a), over soft dents by `dents` (b).
 *
 * @module
 */

import { type BakeGraphContext, type BakeGraphOutput, valueNoise } from "./bake_noise.ts";

/** Dent cells per tile. */
const DENT_CELLS = 3;

/** The speckle graph. */
export function speckleGraph(
  { tsl, uv, seed, a: density, b: dents, features }: BakeGraphContext,
): BakeGraphOutput {
  const { smoothstep } = tsl;
  const fleckNoise = valueNoise(tsl, uv.mul(features), features, features, seed);
  const threshold = density.mul(-0.25).add(0.85);
  const fleck = smoothstep(threshold, threshold.add(0.05), fleckNoise);
  const tone = valueNoise(tsl, uv.mul(features), features, features, seed.add(53)).sub(0.5);
  const dent = smoothstep(
    0.6,
    0.9,
    valueNoise(tsl, uv.mul(DENT_CELLS), DENT_CELLS, DENT_CELLS, seed.add(97)),
  ).mul(dents);
  return {
    albedo: fleck.mul(tone).mul(1.6),
    height: dent.mul(-0.5).add(0.5),
    cavity: dent.mul(-0.2).add(1),
  };
}
