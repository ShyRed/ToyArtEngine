/**
 * Ground heights under a Grass Field (REN-38; M21 contract §12.2): a
 * {@link GRASS_HEIGHT_SAMPLES} × {@link GRASS_HEIGHT_SAMPLES} grid over the field, relative to the
 * field's own height, which the blade vertex stage interpolates so blades stand on the ground.
 * Authored fields sample `CameraPhysics.groundBelow`; Open World fields the Chunk's terrain.
 * Pure and three-free.
 *
 * Sample (column, row) sits at field-local x = column / (samples − 1) · size.x (from the −X edge),
 * z likewise from the −Z edge.
 *
 * @module
 */

/** Height samples per field side. */
export const GRASS_HEIGHT_SAMPLES = 33;

/**
 * Ground height at a field-local point (m from the field's −X −Z corner), relative to the field's
 * own height; null where there is no ground (the sample keeps 0).
 */
export type GrassGroundSampler = (localX: number, localZ: number) => number | null;

/** Fills row `row` of `out` (samples² floats) from `sampler`. */
export function fillGrassHeightRow(
  out: Float32Array,
  row: number,
  size: { readonly x: number; readonly y: number },
  sampler: GrassGroundSampler,
): void {
  const last = GRASS_HEIGHT_SAMPLES - 1;
  const z = (row / last) * size.y;
  for (let column = 0; column < GRASS_HEIGHT_SAMPLES; column++) {
    const height = sampler((column / last) * size.x, z);
    out[row * GRASS_HEIGHT_SAMPLES + column] = height ?? 0;
  }
}

/** Fills every row of `out` (samples² floats) and returns it. */
export function fillGrassHeights(
  out: Float32Array,
  size: { readonly x: number; readonly y: number },
  sampler: GrassGroundSampler,
): Float32Array {
  for (let row = 0; row < GRASS_HEIGHT_SAMPLES; row++) fillGrassHeightRow(out, row, size, sampler);
  return out;
}

/**
 * Bilinear height of a terrain grid of `samples` per side spaced `spacing` m, at local (x, z) from
 * its first sample (CPU twin of the Open World terrain sampling).
 */
export function terrainHeightAt(
  heights: Float32Array,
  samples: number,
  spacing: number,
  x: number,
  z: number,
): number {
  const last = samples - 1;
  const fx = Math.max(0, Math.min(last, x / spacing));
  const fz = Math.max(0, Math.min(last, z / spacing));
  const x0 = Math.min(last - 1, Math.floor(fx));
  const z0 = Math.min(last - 1, Math.floor(fz));
  const tx = fx - x0;
  const tz = fz - z0;
  const at = (column: number, row: number) => heights[row * samples + column];
  const top = at(x0, z0) * (1 - tx) + at(x0 + 1, z0) * tx;
  const bottom = at(x0, z0 + 1) * (1 - tx) + at(x0 + 1, z0 + 1) * tx;
  return top * (1 - tz) + bottom * tz;
}
