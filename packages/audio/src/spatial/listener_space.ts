/**
 * Listener-local coordinates (AUD-04, M14 contract §7.3), pure and allocation-free. The Web Audio
 * listener stays at the origin facing −z; each spatial voice's panner gets the source's World
 * Position minus the listener's (float64), rotated by the listener's yaw, with the lateral axis
 * scaled by Audio Feel `stereoWidth` and the vector rescaled to its original length. Large World
 * Positions never lose precision, and Floating Origin recenters need no handling.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";

/** A mutable Vec3 the functions write into. */
export interface MutableVec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Writes `source − listener` in listener space into `out`: +x right, +y up, −z ahead.
 * `forward` is the listener's horizontal unit forward (y ignored). `stereoWidth` (0..1) scales
 * the lateral offset; the result keeps the original distance (distance attenuation is unchanged).
 * A source that is purely lateral at width 0 lands straight ahead at its distance.
 */
export function toListenerSpace(
  source: Readonly<Vec3>,
  listener: Readonly<Vec3>,
  forward: Readonly<Vec3>,
  stereoWidth: number,
  out: MutableVec3,
): MutableVec3 {
  const dx = source.x - listener.x;
  const dy = source.y - listener.y;
  const dz = source.z - listener.z;
  const fx = forward.x;
  const fz = forward.z;
  // right = (−fz, 0, fx); local x = d · right, local z = −(d · forward).
  const localX = -dx * fz + dz * fx;
  const localZ = -(dx * fx + dz * fz);
  const length = Math.sqrt(localX * localX + dy * dy + localZ * localZ);
  const width = stereoWidth >= 1 ? 1 : stereoWidth <= 0 ? 0 : stereoWidth;
  const scaledX = localX * width;
  const scaledLength = Math.sqrt(scaledX * scaledX + dy * dy + localZ * localZ);
  if (scaledLength === 0) {
    out.x = 0;
    out.y = 0;
    out.z = -length;
    return out;
  }
  const rescale = length / scaledLength;
  out.x = scaledX * rescale;
  out.y = dy * rescale;
  out.z = localZ * rescale;
  return out;
}

/** Yaw of a listener-space direction: 0 ahead, +π/2 right, ±π behind (caption cues, §14.1). */
export function listenerYaw(local: Readonly<Vec3>): number {
  return Math.atan2(local.x, -local.z);
}

/** Squared distance between two points (no allocation). */
export function distanceSquared(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}
