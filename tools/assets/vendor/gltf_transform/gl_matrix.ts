/**
 * Vendored from gl-matrix 3.4.4 (MIT, Copyright (c) 2015-2021 Brandon Jones, Colin MacKenzie IV;
 * see LICENSE.md), as bundled in @gltf-transform/functions 4.5.1. Only the functions the vendored
 * transforms use, unchanged in behaviour, so the port needs no `gl-matrix` dependency.
 *
 * @module
 */

/** A mutable 3- or 4-component vector or 4x4 matrix (column-major). */
type Numbers = number[] | Float32Array | Float64Array;
/** A readable vector or matrix. */
type ReadonlyNumbers = ArrayLike<number>;

/** mat4.invert: out = a^-1, or null when `a` is not invertible. */
export function invert<T extends Numbers>(out: T, a: ReadonlyNumbers): T | null {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  det = 1 / det;
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

/** mat4.multiply: out = a * b. */
export function multiply<T extends Numbers>(out: T, a: ReadonlyNumbers, b: ReadonlyNumbers): T {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let column = 0; column < 4; column++) {
    const b0 = b[column * 4],
      b1 = b[column * 4 + 1],
      b2 = b[column * 4 + 2],
      b3 = b[column * 4 + 3];
    out[column * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[column * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[column * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[column * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  }
  return out;
}

/** mat4.fromScaling. */
export function fromScaling<T extends Numbers>(out: T, v: ReadonlyNumbers): T {
  out[0] = v[0];
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  out[4] = 0;
  out[5] = v[1];
  out[6] = 0;
  out[7] = 0;
  out[8] = 0;
  out[9] = 0;
  out[10] = v[2];
  out[11] = 0;
  out[12] = 0;
  out[13] = 0;
  out[14] = 0;
  out[15] = 1;
  return out;
}

/** mat4.fromRotationTranslationScale. */
export function fromRotationTranslationScale<T extends Numbers>(
  out: T,
  q: ReadonlyNumbers,
  v: ReadonlyNumbers,
  s: ReadonlyNumbers,
): T {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const sx = s[0], sy = s[1], sz = s[2];
  out[0] = (1 - (yy + zz)) * sx;
  out[1] = (xy + wz) * sx;
  out[2] = (xz - wy) * sx;
  out[3] = 0;
  out[4] = (xy - wz) * sy;
  out[5] = (1 - (xx + zz)) * sy;
  out[6] = (yz + wx) * sy;
  out[7] = 0;
  out[8] = (xz + wy) * sz;
  out[9] = (yz - wx) * sz;
  out[10] = (1 - (xx + yy)) * sz;
  out[11] = 0;
  out[12] = v[0];
  out[13] = v[1];
  out[14] = v[2];
  out[15] = 1;
  return out;
}

/** vec3.multiply. */
export function mulVec3<T extends Numbers>(out: T, a: ReadonlyNumbers, b: ReadonlyNumbers): T {
  out[0] = a[0] * b[0];
  out[1] = a[1] * b[1];
  out[2] = a[2] * b[2];
  return out;
}

/** vec3.min. */
export function minVec3<T extends Numbers>(out: T, a: ReadonlyNumbers, b: ReadonlyNumbers): T {
  out[0] = Math.min(a[0], b[0]);
  out[1] = Math.min(a[1], b[1]);
  out[2] = Math.min(a[2], b[2]);
  return out;
}

/** vec3.max. */
export function maxVec3<T extends Numbers>(out: T, a: ReadonlyNumbers, b: ReadonlyNumbers): T {
  out[0] = Math.max(a[0], b[0]);
  out[1] = Math.max(a[1], b[1]);
  out[2] = Math.max(a[2], b[2]);
  return out;
}

/** vec3.scale. */
export function scaleVec3<T extends Numbers>(out: T, a: ReadonlyNumbers, b: number): T {
  out[0] = a[0] * b;
  out[1] = a[1] * b;
  out[2] = a[2] * b;
  return out;
}

/** vec3.transformMat4 (w implicitly 1). */
export function transformMat4<T extends Numbers>(
  out: T,
  a: ReadonlyNumbers,
  m: ReadonlyNumbers,
): T {
  const x = a[0], y = a[1], z = a[2];
  const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
  out[0] = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
  out[1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  out[2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
  return out;
}

/** vec4.create (a Float32Array, as gl-matrix's ARRAY_TYPE). */
export function createVec4(): Float32Array {
  return new Float32Array(4);
}

/** vec4.add. */
export function addVec4<T extends Numbers>(out: T, a: ReadonlyNumbers, b: ReadonlyNumbers): T {
  out[0] = a[0] + b[0];
  out[1] = a[1] + b[1];
  out[2] = a[2] + b[2];
  out[3] = a[3] + b[3];
  return out;
}

/** vec4.subtract. */
export function subVec4<T extends Numbers>(out: T, a: ReadonlyNumbers, b: ReadonlyNumbers): T {
  out[0] = a[0] - b[0];
  out[1] = a[1] - b[1];
  out[2] = a[2] - b[2];
  out[3] = a[3] - b[3];
  return out;
}

/** vec4.multiply. */
export function mulVec4<T extends Numbers>(out: T, a: ReadonlyNumbers, b: ReadonlyNumbers): T {
  out[0] = a[0] * b[0];
  out[1] = a[1] * b[1];
  out[2] = a[2] * b[2];
  out[3] = a[3] * b[3];
  return out;
}

/** vec4.scale. */
export function scaleVec4<T extends Numbers>(out: T, a: ReadonlyNumbers, b: number): T {
  out[0] = a[0] * b;
  out[1] = a[1] * b;
  out[2] = a[2] * b;
  out[3] = a[3] * b;
  return out;
}

/** vec4.length. */
export function lengthVec4(a: ReadonlyNumbers): number {
  return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2] + a[3] * a[3]);
}
