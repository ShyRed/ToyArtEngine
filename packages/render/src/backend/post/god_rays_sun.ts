/**
 * Where the god rays radiate from (REN-34; M21 contract §6.2), pure and allocation-free: the
 * screen position of the light direction (a point at infinity) and how much it is "in view".
 *
 * ```text
 * view   = R(view matrix) · dir;  clip = P · (view, 0);  uv = (ndc.x / 2 + ½, ½ − ndc.y / 2)
 * inView = (1 − smoothstep(0, 0.5, outside)) · smoothstep(0, 0.15, facing)
 * ```
 *
 * `outside` is how far the point lies beyond the screen edge in screen sizes (so the rays fade out
 * by half a screen outside); `facing` is the cosine between the light direction and the camera's
 * forward axis, so a light behind the camera gives 0. An orthographic camera (editor views) has no
 * vanishing point for a direction: 0.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { smoothstep } from "../../post/style_vector_reads.ts";

/** The light's screen position (`screenUV`, y = 0 at the top) and its 0..1 visibility. */
export interface GodRaySun {
  x: number;
  y: number;
  inView: number;
}

/** A fresh value at the screen centre, out of view. */
export function createGodRaySun(): GodRaySun {
  return { x: 0.5, y: 0.5, inView: 0 };
}

/**
 * Fills `out` for unit direction `toLight` (world space, toward the light) seen through a camera
 * with column-major `view` (world → view) and `projection` matrices.
 */
export function godRaySun(
  view: ArrayLike<number>,
  projection: ArrayLike<number>,
  toLight: Readonly<Vec3>,
  out: GodRaySun,
): GodRaySun {
  const vx = view[0] * toLight.x + view[4] * toLight.y + view[8] * toLight.z;
  const vy = view[1] * toLight.x + view[5] * toLight.y + view[9] * toLight.z;
  const vz = view[2] * toLight.x + view[6] * toLight.y + view[10] * toLight.z;
  const cw = projection[3] * vx + projection[7] * vy + projection[11] * vz;
  if (projection[15] !== 0 || cw <= 1e-4) {
    out.x = 0.5;
    out.y = 0.5;
    out.inView = 0;
    return out;
  }
  const cx = projection[0] * vx + projection[4] * vy + projection[8] * vz;
  const cy = projection[1] * vx + projection[5] * vy + projection[9] * vz;
  out.x = (cx / cw) * 0.5 + 0.5;
  out.y = 0.5 - (cy / cw) * 0.5;
  const outside = Math.max(Math.abs(out.x - 0.5) - 0.5, Math.abs(out.y - 0.5) - 0.5, 0);
  out.inView = (1 - smoothstep(0, 0.5, outside)) * smoothstep(0, 0.15, -vz);
  return out;
}
