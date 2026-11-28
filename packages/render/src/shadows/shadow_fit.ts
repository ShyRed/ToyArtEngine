/**
 * The key light's shadow camera fit (REN-11, M03 contract §7.3): it covers the visible ground area
 * plus 4 m (principles.md §4) and its center is snapped to the shadow texel grid in light space, so
 * shadows do not shimmer while the camera follows. Pure and allocation-free.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";

/** Extra shadow coverage around the visible area, meters (principles.md §4). */
export const SHADOW_MARGIN_M = 4;

/** What the fit needs from the Frame. */
export interface ShadowFitFrame {
  /** The camera aim point (float64 World Position). */
  readonly aim: Readonly<Vec3>;
  /** Unit vector from the ground toward the key light. */
  readonly lightDirection: Readonly<Vec3>;
  /** Half the larger visible ground extent at the current zoom, meters. */
  readonly visibleHalfExtent: number;
}

/** The fitted shadow camera: its center (World Position on the light axis through it) and size. */
export interface ShadowFit {
  readonly center: Vec3;
  /** Half the side of the orthographic shadow frustum, meters (a whole number). */
  halfExtent: number;
}

/** A fit result to reuse across Frames. */
export function createShadowFit(): ShadowFit {
  return { center: { x: 0, y: 0, z: 0 }, halfExtent: 0 };
}

/**
 * Fits the shadow camera for `mapSize` texels: `halfExtent = ceil(visibleHalfExtent + 4)`, and the
 * aim is rounded to multiples of `2 · halfExtent / mapSize` along the light-space axes (right, up
 * and depth), so a camera that moves less than half a texel keeps the same center. `mapSize` 0 (no
 * shadow map) skips the snapping.
 */
export function fitShadowCamera(frame: ShadowFitFrame, mapSize: number, out: ShadowFit): ShadowFit {
  const halfExtent = Math.ceil(Math.max(frame.visibleHalfExtent, 0) + SHADOW_MARGIN_M);
  out.halfExtent = halfExtent;
  const aim = frame.aim;
  if (mapSize <= 0) {
    out.center.x = aim.x;
    out.center.y = aim.y;
    out.center.z = aim.z;
    return out;
  }
  const d = frame.lightDirection;
  // right = normalize(worldUp × d); up = d × right. A light straight overhead uses +X as right.
  let rx = d.z;
  let rz = -d.x;
  const rightLength = Math.hypot(rx, rz);
  if (rightLength < 1e-6) {
    rx = 1;
    rz = 0;
  } else {
    rx /= rightLength;
    rz /= rightLength;
  }
  const ux = d.y * rz;
  const uy = d.z * rx - d.x * rz;
  const uz = -d.y * rx;
  const texel = (2 * halfExtent) / mapSize;
  const along = Math.round((aim.x * d.x + aim.y * d.y + aim.z * d.z) / texel) * texel;
  const right = Math.round((aim.x * rx + aim.z * rz) / texel) * texel;
  const up = Math.round((aim.x * ux + aim.y * uy + aim.z * uz) / texel) * texel;
  out.center.x = rx * right + ux * up + d.x * along;
  out.center.y = uy * up + d.y * along;
  out.center.z = rz * right + uz * up + d.z * along;
  return out;
}
