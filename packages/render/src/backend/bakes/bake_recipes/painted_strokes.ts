/**
 * Bake Recipe `paintedStrokes` (felt lawn, foliage; M21 §11.1): `features` cells per tile of
 * elongated paint dabs (stretched cellular noise), each its own shade by `density` (b), ridged in
 * the middle with soft gaps between dabs.
 *
 * @module
 */

import { type BakeGraphContext, type BakeGraphOutput, worley } from "./bake_noise.ts";

/** How much longer than wide a stroke is. */
const STROKE_STRETCH: readonly [number, number] = [1, 2.6];

/** The painted strokes graph. */
export function paintedStrokesGraph(
  { tsl, uv, seed, b: density, features }: BakeGraphContext,
): BakeGraphOutput {
  const { smoothstep } = tsl;
  const strokes = worley(tsl, uv, features, seed, STROKE_STRETCH);
  const ridge = smoothstep(0.9, 0, strokes.f1);
  const gap = smoothstep(0.35, 0.6, strokes.f1).mul(density);
  return {
    albedo: strokes.id.sub(0.5).mul(density.mul(0.6)).sub(gap.mul(0.2)),
    height: ridge,
    cavity: gap.mul(-0.3).add(1),
  };
}
