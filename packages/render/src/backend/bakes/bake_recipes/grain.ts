/**
 * Bake Recipe `grain` (wood; M21 §11.1): `features` growth rings per tile running along u, warped by
 * periodic noise and darkened by `rings` (a), with elongated pores by `pores` (b).
 *
 * @module
 */

import { type BakeGraphContext, type BakeGraphOutput, valueNoise } from "./bake_noise.ts";

/** Pores across one tile (u) and along it (v): long thin streaks. */
const PORES_U = 6;
const PORES_V = 96;

/** The grain graph. */
export function grainGraph(
  { tsl, uv, seed, a: rings, b: pores, features }: BakeGraphContext,
): BakeGraphOutput {
  const { fract, smoothstep, vec2 } = tsl;
  const warp = valueNoise(tsl, uv.mul(4), 4, 4, seed).sub(0.5).mul(1.4);
  const ring = fract(uv.y.mul(features).add(warp));
  const late = smoothstep(0.55, 0.95, ring); // the dark latewood band of each ring
  const pore = smoothstep(
    0.78,
    0.92,
    valueNoise(tsl, vec2(uv.x.mul(PORES_U), uv.y.mul(PORES_V)), PORES_U, PORES_V, seed.add(7)),
  ).mul(pores);
  return {
    albedo: late.mul(rings).mul(-0.6).add(ring.sub(0.5).mul(0.15)).sub(pore.mul(0.4)),
    height: late.oneMinus().mul(0.6).add(0.2).sub(pore.mul(0.3)),
    cavity: pore.mul(-0.5).add(1),
  };
}
