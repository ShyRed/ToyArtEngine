/**
 * Bake Recipe `stitching` (fabric, felt; M21 §11.1): a diamond quilt of `features` cells per tile,
 * each cell puffed by `puff` (b), with sunken seams, a dashed thread along them and a slight
 * colour change per cell.
 *
 * @module
 */

import { type BakeGraphContext, type BakeGraphOutput, latticeHash, wrap } from "./bake_noise.ts";

/** The stitching graph. */
export function stitchingGraph(
  { tsl, uv, seed, b: puff, features }: BakeGraphContext,
): BakeGraphOutput {
  const { fract, min, smoothstep, step } = tsl;
  // Diagonal coordinates: an integer cell count keeps both families of seams periodic.
  const s = uv.x.add(uv.y).mul(features);
  const t = uv.x.sub(uv.y).mul(features);
  const fs = fract(s), ft = fract(t);
  const toSeam = min(min(fs, fs.oneMinus()), min(ft, ft.oneMinus())); // 0 seam … 0.5 centre
  const cellId = latticeHash(
    tsl,
    wrap(tsl, tsl.floor(s), features),
    wrap(tsl, tsl.floor(t), features),
    seed,
  );
  const puffed = smoothstep(0, 0.5, toSeam).pow(0.6);
  const onSeam = smoothstep(0.06, 0.02, toSeam);
  const dashes = step(0.5, fract(s.add(t).mul(3)));
  const thread = onSeam.mul(dashes);
  return {
    albedo: cellId.sub(0.5).mul(0.3).add(thread.mul(0.5)).sub(onSeam.mul(0.25)),
    height: puffed.mul(puff.mul(0.8).add(0.2)),
    cavity: smoothstep(0, 0.07, toSeam).mul(0.6).add(0.4),
  };
}
