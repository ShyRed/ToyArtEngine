/**
 * `renderer.screenRect` math (M03 contract §8.3): the 8 corners of an object's local bounds through
 * its world matrix and the Used Camera's view-projection, as a pixel rectangle of an image of the
 * given size (top-left origin), clamped to the image. Pure; matrices are column-major 4×4 arrays
 * (the three.js `Matrix4.elements` layout).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { ScreenRect } from "../renderer.ts";

/** A column-major 4×4 matrix. */
export type Matrix4Elements = ArrayLike<number>;

/** `out = a · b` (column-major 4×4). Returns `out`. */
export function multiplyMatrices(
  a: Matrix4Elements,
  b: Matrix4Elements,
  out: Float64Array,
): Float64Array {
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[column * 4 + k];
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

const modelViewProjection = new Float64Array(16);

/**
 * The screen rectangle of local bounds `min`..`max` under `model` (object to world) and
 * `viewProjection` (world to clip), in pixels of a `width` × `height` image; null when a corner is
 * behind the camera or the clamped rectangle is empty.
 */
export function projectBoundsToRect(
  min: Readonly<Vec3>,
  max: Readonly<Vec3>,
  model: Matrix4Elements,
  viewProjection: Matrix4Elements,
  width: number,
  height: number,
): ScreenRect | null {
  const m = multiplyMatrices(viewProjection, model, modelViewProjection);
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let corner = 0; corner < 8; corner++) {
    const x = corner & 1 ? max.x : min.x;
    const y = corner & 2 ? max.y : min.y;
    const z = corner & 4 ? max.z : min.z;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (!(w > 1e-9)) return null; // behind (or on) the camera plane
    const ndcX = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    const ndcY = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    const px = (ndcX + 1) * 0.5 * width;
    const py = (1 - ndcY) * 0.5 * height;
    if (px < left) left = px;
    if (px > right) right = px;
    if (py < top) top = py;
    if (py > bottom) bottom = py;
  }
  const x0 = Math.max(0, Math.min(width, left));
  const x1 = Math.max(0, Math.min(width, right));
  const y0 = Math.max(0, Math.min(height, top));
  const y1 = Math.max(0, Math.min(height, bottom));
  if (x1 - x0 <= 0 || y1 - y0 <= 0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The smallest rectangle holding every rectangle of `rects`; null when there is none. */
export function unionRects(
  rects: readonly { x: number; y: number; width: number; height: number }[],
): { x: number; y: number; width: number; height: number } | null {
  if (rects.length === 0) return null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
