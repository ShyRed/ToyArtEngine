/**
 * Where a Toy Figure's Face Decal sits (M21 contract §15.1, §15.4): the head is an ellipsoid of
 * radii `headRadius × HEAD_SCALE` around (0, headCenterY, 0); `faceQuad` is the rectangle in front
 * of it, and {@link faceSurfacePoint} wraps a point of that rectangle onto the head surface, so
 * render can draw the decal as a curved grid that hugs the head. Pure, eager-safe.
 *
 * @module
 */

import type { GeneratedFigure } from "./toy_figure_spec.ts";

/** Head ellipsoid radii as ratios of `headRadius` (x, y, z). */
export const HEAD_SCALE = Object.freeze({ x: 1, y: 0.96, z: 0.98 });

/** faceQuad centre: `headRadius × FACE_DEPTH` in front of the head centre … */
const FACE_DEPTH = 0.97;
/** … and `headRadius × FACE_DROP` below it. */
const FACE_DROP = 0.08;
/** faceQuad size as ratios of `headRadius` (width, height). */
const FACE_SIZE = Object.freeze([1.35, 0.95]);
/** How far the decal floats above the head surface, as a ratio of `headRadius`. */
const FACE_LIFT = 0.012;

/** The faceQuad of a head of `headRadius` centred at height `headCenterY`. */
export function faceQuadOf(
  headCenterY: number,
  headRadius: number,
): GeneratedFigure["faceQuad"] {
  return {
    bone: "head",
    center: [0, headCenterY - headRadius * FACE_DROP, headRadius * FACE_DEPTH],
    size: [headRadius * FACE_SIZE[0], headRadius * FACE_SIZE[1]],
  };
}

/**
 * The model-space point and unit normal of the decal at (u, v) ∈ [0, 1]² of `faceQuad` (u to the
 * figure's left, +X; v up), wrapped onto the head surface: written to `out` as x, y, z, nx, ny, nz.
 */
export function faceSurfacePoint(
  faceQuad: GeneratedFigure["faceQuad"],
  u: number,
  v: number,
  out: Float64Array | Float32Array,
  offset = 0,
): void {
  const radius = faceQuad.center[2] / FACE_DEPTH;
  const centerY = faceQuad.center[1] + radius * FACE_DROP;
  const x = faceQuad.center[0] + (u - 0.5) * faceQuad.size[0];
  const y = faceQuad.center[1] + (v - 0.5) * faceQuad.size[1];
  const rx = radius * HEAD_SCALE.x;
  const ry = radius * HEAD_SCALE.y;
  const rz = radius * HEAD_SCALE.z;
  const dx = x / rx;
  const dy = (y - centerY) / ry;
  const z = rz * Math.sqrt(Math.max(0.02, 1 - dx * dx - dy * dy));
  // Ellipsoid normal: gradient of x²/rx² + y²/ry² + z²/rz².
  let nx = x / (rx * rx), ny = (y - centerY) / (ry * ry), nz = z / (rz * rz);
  const length = Math.hypot(nx, ny, nz);
  nx /= length;
  ny /= length;
  nz /= length;
  const lift = radius * FACE_LIFT;
  out[offset] = x + nx * lift;
  out[offset + 1] = y + ny * lift;
  out[offset + 2] = z + nz * lift;
  out[offset + 3] = nx;
  out[offset + 4] = ny;
  out[offset + 5] = nz;
}
