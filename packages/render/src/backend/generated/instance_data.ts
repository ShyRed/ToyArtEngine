/**
 * Per-instance data of generated batches (M11 contract §11.3, §11.4), three-free:
 *
 * - instance matrices from the 5-float transforms of an `InstanceBatch` (x, y, z, yaw about +Y,
 *   uniform scale), column-major as three.js stores them;
 * - `instanceTint` (dL, dHue), the phase (the rank; since M23 §4.4 `ownerState.z`, which replaced
 *   M11's `instancePhase`) and `instanceOrigin` (the instance pivot in the owner's space, for the
 *   distance fade);
 * - density: instances are sorted by rank, so a Quality Preset's `decorDensity` only sets
 *   `count = upperBound(ranks, decorDensity)` (no regeneration, no new buffers);
 * - 4×4 helpers for owner (Entity) matrices and static-batch item matrices;
 * - since M23 (§5.2): the largest instance scale of a batch, recorded on its mesh as
 *   `userData[MAX_INSTANCE_SCALE_KEY]` for the far cascade caster filter.
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";

/** Floats per instance transform in an `InstanceBatch` (x, y, z, yaw, scale). */
export const TRANSFORM_FLOATS = 5;
/** Floats per instance tint (dL, dHue degrees). */
export const TINT_FLOATS = 2;

/**
 * `userData` key of an instanced batch's largest instance scale (M23 §5.2): the far cascade
 * filter multiplies the geometry's bounding radius by it. Generated, owner and card batches write
 * it when their instance data is built; a mesh without it counts as 1.
 */
export const MAX_INSTANCE_SCALE_KEY = "toyartMaxInstanceScale";

/** The per-instance arrays one instanced batch uploads. */
export interface InstanceArrays {
  /** 16 floats per instance, column-major. */
  readonly matrices: Float32Array;
  /** 2 floats per instance: dL, dHue (degrees). */
  readonly tints: Float32Array;
  /** 1 float per instance in [0, 1): the sway phase (from the rank). */
  readonly phases: Float32Array;
  /** 3 floats per instance: the pivot in the owner's space (distance fade). */
  readonly origins: Float32Array;
  /** Instances held. */
  readonly count: number;
  /** The largest instance scale (uniform scale × the footprint when it widens), 0 when empty. */
  readonly maxScale: number;
}

/** Number of ranks below `value` in an ascending array (binary search). */
export function upperBound(ranks: Readonly<Float32Array>, value: number): number {
  let low = 0;
  let high = ranks.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (ranks[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Instances drawn at a decor density: `upperBound(ranks, density)` when the batch thins with
 * density (scatter placements), else every instance (single-Generator Recipes, Kit Grids).
 */
export function densityCount(
  ranks: Readonly<Float32Array>,
  density: number,
  thins: boolean,
): number {
  if (!thins || density >= 1) return ranks.length;
  return upperBound(ranks, density);
}

/**
 * Writes translate(x, y, z) · rotateY(yaw) · scale(s) · scale(f, 1, f) at `out[offset..offset+16]`
 * (`footprint` f, default 1, scales X and Z only; it commutes with the yaw).
 */
export function writeYawScaleMatrix(
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: number,
  out: Float32Array | Float64Array,
  offset: number,
  footprint = 1,
): void {
  const c = Math.cos(yaw) * scale * footprint;
  const s = Math.sin(yaw) * scale * footprint;
  out[offset] = c;
  out[offset + 1] = 0;
  out[offset + 2] = -s;
  out[offset + 3] = 0;
  out[offset + 4] = 0;
  out[offset + 5] = scale;
  out[offset + 6] = 0;
  out[offset + 7] = 0;
  out[offset + 8] = s;
  out[offset + 9] = 0;
  out[offset + 10] = c;
  out[offset + 11] = 0;
  out[offset + 12] = x;
  out[offset + 13] = y;
  out[offset + 14] = z;
  out[offset + 15] = 1;
}

/** Builds the per-instance arrays of a batch's transforms, tints and ranks (`footprint`: XZ scale). */
export function instanceArrays(
  transforms: Readonly<Float32Array>,
  tints: Readonly<Float32Array> | null,
  ranks: Readonly<Float32Array>,
  footprint = 1,
): InstanceArrays {
  const count = transforms.length / TRANSFORM_FLOATS;
  const matrices = new Float32Array(count * 16);
  const origins = new Float32Array(count * 3);
  let maxScale = 0;
  const widen = Math.max(1, Math.abs(footprint));
  for (let index = 0; index < count; index++) {
    const t = index * TRANSFORM_FLOATS;
    maxScale = Math.max(maxScale, Math.abs(transforms[t + 4]) * widen);
    writeYawScaleMatrix(
      transforms[t],
      transforms[t + 1],
      transforms[t + 2],
      transforms[t + 3],
      transforms[t + 4],
      matrices,
      index * 16,
      footprint,
    );
    origins[index * 3] = transforms[t];
    origins[index * 3 + 1] = transforms[t + 1];
    origins[index * 3 + 2] = transforms[t + 2];
  }
  return {
    matrices,
    tints: tints === null ? new Float32Array(count * TINT_FLOATS) : Float32Array.from(tints),
    phases: ranks.length === count ? Float32Array.from(ranks) : new Float32Array(count),
    origins,
    count,
    maxScale,
  };
}

/** Writes the column-major matrix of position · rotation · scale at `out[offset..]`. */
export function composeMatrix(
  position: Readonly<Vec3>,
  rotation: Readonly<Quat>,
  scale: Readonly<Vec3>,
  out: Float32Array | Float64Array,
  offset = 0,
): void {
  const { x, y, z, w } = rotation;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  out[offset] = (1 - (yy + zz)) * scale.x;
  out[offset + 1] = (xy + wz) * scale.x;
  out[offset + 2] = (xz - wy) * scale.x;
  out[offset + 3] = 0;
  out[offset + 4] = (xy - wz) * scale.y;
  out[offset + 5] = (1 - (xx + zz)) * scale.y;
  out[offset + 6] = (yz + wx) * scale.y;
  out[offset + 7] = 0;
  out[offset + 8] = (xz + wy) * scale.z;
  out[offset + 9] = (yz - wx) * scale.z;
  out[offset + 10] = (1 - (xx + yy)) * scale.z;
  out[offset + 11] = 0;
  out[offset + 12] = position.x;
  out[offset + 13] = position.y;
  out[offset + 14] = position.z;
  out[offset + 15] = 1;
}

/** `out = a · b` for column-major 4×4 matrices (out may not alias a or b). */
export function multiplyMatrices(
  a: Readonly<ArrayLike<number>>,
  aOffset: number,
  b: Readonly<ArrayLike<number>>,
  bOffset: number,
  out: Float32Array | Float64Array,
  outOffset: number,
): void {
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[aOffset + k * 4 + row] * b[bOffset + column * 4 + k];
      }
      out[outOffset + column * 4 + row] = sum;
    }
  }
}

/** Transforms the point (x, y, z) by a column-major matrix into `out` (x, y, z). */
export function transformPoint(
  m: Readonly<ArrayLike<number>>,
  x: number,
  y: number,
  z: number,
  out: { x: number; y: number; z: number },
): void {
  out.x = m[0] * x + m[4] * y + m[8] * z + m[12];
  out.y = m[1] * x + m[5] * y + m[9] * z + m[13];
  out.z = m[2] * x + m[6] * y + m[10] * z + m[14];
}
