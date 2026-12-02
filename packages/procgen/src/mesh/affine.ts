/**
 * Affine transforms for mesh utilities (internal): a 3×3 linear part, a translation, the normal
 * matrix (inverse transpose) and whether the transform mirrors (negative determinant).
 *
 * @module
 */

import type { Quat, Vec2, Vec3 } from "@toyart/core";

/** How to place a mesh: scale first, then rotate, then translate. */
export interface MeshTransform {
  readonly position?: Vec3;
  /** Quaternion xyzw; or use rotationY for the common case. */
  readonly rotation?: Quat;
  /** Rotation about +Y in radians (applied after `rotation` when both are given). */
  readonly rotationY?: number;
  readonly scale?: Vec3 | number;
}

/** A resolved affine transform. Matrices are row-major 3×3. */
export interface Affine {
  readonly linear: readonly number[];
  readonly translation: readonly [number, number, number];
  readonly normal: readonly number[];
  /** True when the determinant is negative: triangle winding must flip. */
  readonly flips: boolean;
}

/** The affine form of a MeshTransform (scale, then rotation, then rotationY, then position). */
export function affineOf(transform: MeshTransform | undefined): Affine {
  const scale = transform?.scale ?? 1;
  const s = typeof scale === "number" ? [scale, scale, scale] : [scale.x, scale.y, scale.z];
  let rotation = identity3();
  if (transform?.rotation !== undefined) rotation = quatMatrix(transform.rotation);
  if (transform?.rotationY !== undefined) {
    rotation = multiply3(yawMatrix(transform.rotationY), rotation);
  }
  const linear = multiply3(rotation, [s[0], 0, 0, 0, s[1], 0, 0, 0, s[2]]);
  const p = transform?.position ?? { x: 0, y: 0, z: 0 };
  return fromLinear(linear, [p.x, p.y, p.z]);
}

/** The affine form of a column-major 4×4 matrix (three.js `Matrix4.elements` order). */
export function affineOfMatrix(m: ArrayLike<number>): Affine {
  const linear = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  return fromLinear(linear, [m[12], m[13], m[14]]);
}

/** True when the transform changes nothing. */
export function isIdentity(affine: Affine): boolean {
  const id = identity3();
  return affine.linear.every((value, i) => value === id[i]) &&
    affine.translation.every((value) => value === 0);
}

/** Applies the affine transform to a point. */
export function transformPoint(a: Affine, x: number, y: number, z: number): Vec3 {
  const m = a.linear;
  return {
    x: m[0] * x + m[1] * y + m[2] * z + a.translation[0],
    y: m[3] * x + m[4] * y + m[5] * z + a.translation[1],
    z: m[6] * x + m[7] * y + m[8] * z + a.translation[2],
  };
}

/** Applies the normal matrix and renormalizes (a zero result falls back to +Y). */
export function transformNormal(a: Affine, x: number, y: number, z: number): Vec3 {
  const m = a.normal;
  return normalize(
    m[0] * x + m[1] * y + m[2] * z,
    m[3] * x + m[4] * y + m[5] * z,
    m[6] * x + m[7] * y + m[8] * z,
  );
}

/** A unit vector, or +Y for a zero vector. */
export function normalize(x: number, y: number, z: number): Vec3 {
  const length = Math.hypot(x, y, z);
  if (length < 1e-12) return { x: 0, y: 1, z: 0 };
  return { x: x / length, y: y / length, z: z / length };
}

/** A 2D vector's length. */
export function length2(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

function fromLinear(linear: number[], translation: [number, number, number]): Affine {
  const det = determinant3(linear);
  const inverse = invert3(linear, det);
  const normal = [
    inverse[0],
    inverse[3],
    inverse[6],
    inverse[1],
    inverse[4],
    inverse[7],
    inverse[2],
    inverse[5],
    inverse[8],
  ];
  return { linear, translation, normal, flips: det < 0 };
}

function identity3(): number[] {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

function yawMatrix(angle: number): number[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}

function quatMatrix(q: Quat): number[] {
  const { x, y, z, w } = q;
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y - z * w),
    2 * (x * z + y * w),
    2 * (x * y + z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z - x * w),
    2 * (x * z - y * w),
    2 * (y * z + x * w),
    1 - 2 * (x * x + y * y),
  ];
}

function multiply3(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(9);
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
      out[row * 3 + column] = a[row * 3] * b[column] + a[row * 3 + 1] * b[3 + column] +
        a[row * 3 + 2] * b[6 + column];
    }
  }
  return out;
}

function determinant3(m: readonly number[]): number {
  return m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6]);
}

/** Inverse of a 3×3 matrix; a singular matrix gives the adjugate (normals still renormalize). */
function invert3(m: readonly number[], det: number): number[] {
  const scale = Math.abs(det) < 1e-20 ? 1 : 1 / det;
  return [
    (m[4] * m[8] - m[5] * m[7]) * scale,
    (m[2] * m[7] - m[1] * m[8]) * scale,
    (m[1] * m[5] - m[2] * m[4]) * scale,
    (m[5] * m[6] - m[3] * m[8]) * scale,
    (m[0] * m[8] - m[2] * m[6]) * scale,
    (m[2] * m[3] - m[0] * m[5]) * scale,
    (m[3] * m[7] - m[4] * m[6]) * scale,
    (m[1] * m[6] - m[0] * m[7]) * scale,
    (m[0] * m[4] - m[1] * m[3]) * scale,
  ];
}
