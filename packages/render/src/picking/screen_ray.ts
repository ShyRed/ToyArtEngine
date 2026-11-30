/**
 * `renderer.screenRay` (M08 contract §6.1): the World-space ray through a canvas point of the last
 * drawn Frame (the game camera or the View Override, perspective or orthographic).
 *
 * Pure and allocation-free: the snapshot's view-projection is inverted into a scratch matrix, two
 * points on the line are unprojected at clip depths 0.25 and 0.75 (inside the clip range of both
 * the WebGPU [0, 1] and the WebGL [-1, 1] conventions), and the origin is moved to the near plane
 * with the view matrix's z row. The origin is absolute (the Floating Origin added back); the
 * direction is a unit vector.
 *
 * @module
 */

import type { ProjectionSnapshot } from "../projection.ts";
import type { MutableRay } from "../renderer.ts";

const inverse = new Float64Array(16);
const near = new Float64Array(3);
const far = new Float64Array(3);

/**
 * Inverts a column-major 4×4 matrix into `out`; false (and `out` unchanged) when it is singular.
 * `out` may not alias `m`.
 */
export function invertMatrix4(m: ArrayLike<number>, out: Float64Array): boolean {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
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
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (det === 0 || !Number.isFinite(det)) return false;
  const inv = 1 / det;
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * inv;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * inv;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * inv;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * inv;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * inv;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * inv;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * inv;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * inv;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * inv;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * inv;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * inv;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * inv;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * inv;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * inv;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * inv;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * inv;
  return true;
}

/** Unprojects clip (x, y, z) through `inverse` into `out` (origin-relative); false at w = 0. */
function unproject(x: number, y: number, z: number, out: Float64Array): boolean {
  const m = inverse;
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w === 0 || !Number.isFinite(w)) return false;
  out[0] = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
  out[1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  out[2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
  return true;
}

/**
 * Writes the ray through canvas point (`x`, `y`) (CSS px from the canvas' top-left) of the Frame
 * `snapshot` recorded into `out`; false (and `out` unchanged) before the first Frame or for a
 * degenerate camera.
 */
export function screenRayFrom(
  snapshot: ProjectionSnapshot,
  x: number,
  y: number,
  out: MutableRay,
): boolean {
  if (!snapshot.valid || !invertMatrix4(snapshot.viewProjection, inverse)) return false;
  const ndcX = (x / snapshot.width) * 2 - 1;
  const ndcY = 1 - (y / snapshot.height) * 2;
  if (!unproject(ndcX, ndcY, 0.25, near) || !unproject(ndcX, ndcY, 0.75, far)) return false;
  let dx = far[0] - near[0];
  let dy = far[1] - near[1];
  let dz = far[2] - near[2];
  const length = Math.hypot(dx, dy, dz);
  if (!(length > 0)) return false;
  dx /= length;
  dy /= length;
  dz /= length;
  // Move the origin along the line to the near plane: viewZ(p) = row · p, -near on that plane.
  const row = snapshot.viewZRow;
  const viewZ = row[0] * near[0] + row[1] * near[1] + row[2] * near[2] + row[3];
  const slope = row[0] * dx + row[1] * dy + row[2] * dz;
  const t = slope === 0 ? 0 : (-snapshot.near - viewZ) / slope;
  const origin = snapshot.origin;
  out.origin.x = near[0] + dx * t + origin.x;
  out.origin.y = near[1] + dy * t + origin.y;
  out.origin.z = near[2] + dz * t + origin.z;
  out.direction.x = dx;
  out.direction.y = dy;
  out.direction.z = dz;
  return true;
}
