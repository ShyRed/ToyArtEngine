/**
 * Bake Recipe `glaze` (ceramic; M21 §11.1): soft pools of thicker, darker glaze by `pooling` (a)
 * and a fine crazing network of `features` cells per tile by `crazing` (b).
 *
 * @module
 */

import { type BakeGraphContext, type BakeGraphOutput, fbm, worley } from "./bake_noise.ts";

/** The glaze graph. */
export function glazeGraph(
  { tsl, uv, seed, a: pooling, b: crazing, features }: BakeGraphContext,
): BakeGraphOutput {
  const { smoothstep } = tsl;
  const pool = fbm(tsl, uv, 3, seed);
  const pooled = smoothstep(0.5, 0.8, pool).mul(pooling);
  const cells = worley(tsl, uv, features, seed.add(31));
  const crack = smoothstep(0.05, 0, cells.f2.sub(cells.f1)).mul(crazing);
  return {
    albedo: pooled.mul(-0.5).sub(crack.mul(0.5)),
    height: pooled.mul(0.3).add(0.5).sub(crack.mul(0.3)),
    cavity: pooled.mul(-0.3).sub(crack.mul(0.4)).add(1),
  };
}
