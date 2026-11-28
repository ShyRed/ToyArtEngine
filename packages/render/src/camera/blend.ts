/**
 * Camera blends (REN-06; M02 contract §8.3, §8.4), pure.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";

/**
 * easeInOutSine on 0..1 (t is clamped). Implemented here because render does not import
 * `@toyart/animation`; the camera dispatcher also eases the FOV with it during a blend.
 */
export function easeInOutSine(t: number): number {
  const clamped = t > 0 ? (t < 1 ? t : 1) : 0; // also maps NaN to 0
  return -(Math.cos(Math.PI * clamped) - 1) / 2;
}

/** Pose between two poses, eased with easeInOutSine(t) (implemented locally; render does not import animation). */
export function blendPose(
  out: { position: Vec3; target: Vec3 },
  from: Readonly<{ position: Vec3; target: Vec3 }>,
  to: Readonly<{ position: Vec3; target: Vec3 }>,
  t: number,
): void {
  const eased = easeInOutSine(t);
  // Each component reads both inputs before it is written, so `out` may alias `from` or `to`.
  out.position.x = mix(from.position.x, to.position.x, eased);
  out.position.y = mix(from.position.y, to.position.y, eased);
  out.position.z = mix(from.position.z, to.position.z, eased);
  out.target.x = mix(from.target.x, to.target.x, eased);
  out.target.y = mix(from.target.y, to.target.y, eased);
  out.target.z = mix(from.target.z, to.target.z, eased);
}

/** a at 0, exactly b at 1. */
function mix(a: number, b: number, t: number): number {
  return t >= 1 ? b : a + (b - a) * t;
}
