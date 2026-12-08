/**
 * Bake Recipe `lumps` (clay walls, stepping stones; M21 §11.1): `features` rounded stone lumps per
 * tile (cellular noise), each its own shade, with crevices between them deepened by `cavities` (b).
 *
 * @module
 */

import { type BakeGraphContext, type BakeGraphOutput, worley } from "./bake_noise.ts";

/** The lumps graph. */
export function lumpsGraph(
  { tsl, uv, seed, b: cavities, features }: BakeGraphContext,
): BakeGraphOutput {
  const { smoothstep } = tsl;
  const cells = worley(tsl, uv, features, seed);
  const dome = smoothstep(0.8, 0, cells.f1);
  const crevice = smoothstep(0.14, 0, cells.f2.sub(cells.f1));
  return {
    albedo: cells.id.sub(0.5).mul(0.35).sub(crevice.mul(cavities).mul(0.3)),
    height: dome.mul(crevice.mul(cavities).mul(-0.6).add(1)),
    cavity: crevice.mul(cavities).mul(-0.7).add(1),
  };
}
