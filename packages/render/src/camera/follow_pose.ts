/**
 * Follow and orbit camera geometry (REN-03; M02 contract §8.3), pure.
 *
 * Same conventions as `threeQuarterPose` (core `quat` yaw convention): at yaw 0 the camera looks
 * toward -Z, so it sits on the +Z side of the aim point; positive yaw turns it counterclockwise seen
 * from above; pitch is the angle of the view direction below the horizon; `distance` is measured
 * along the view direction.
 *
 * @module
 */

import { degToRad, type Vec3 } from "@toyart/core";
import type { CAMERA_RIG_DEFAULTS } from "./rig_defaults.ts";

/** Camera position for an aim point, yaw/pitch (deg) and distance; same yaw convention as threeQuarterPose. */
export function followPose(
  out: { position: Vec3; target: Vec3 },
  aim: Readonly<Vec3>,
  yawDeg: number,
  pitchDeg: number,
  distance: number,
): void {
  const yaw = degToRad(yawDeg);
  const pitch = degToRad(pitchDeg);
  const horizontal = Math.cos(pitch) * distance;

  // Read the aim point first: `out.target` may be the same object as `aim`.
  const aimX = aim.x;
  const aimY = aim.y;
  const aimZ = aim.z;
  out.target.x = aimX;
  out.target.y = aimY;
  out.target.z = aimZ;
  out.position.x = aimX + Math.sin(yaw) * horizontal;
  out.position.y = aimY + Math.sin(pitch) * distance;
  out.position.z = aimZ + Math.cos(yaw) * horizontal;
}

/**
 * Distance after avoidance: min(desired, hit − margin), never below minDistance; recovers outward at
 * recoverSpeed m/s.
 *
 * Pulling in happens at once (the camera never stays inside geometry); moving back out is limited
 * to `collisionRecoverSpeed × dt` per call. A `desired` distance below `minDistance` (a short
 * `rigSettings.distance` at a small zoom) is kept as it is.
 */
export function avoidCollision(
  current: number,
  desired: number,
  hitDistance: number | null,
  dt: number,
  defaults: typeof CAMERA_RIG_DEFAULTS.follow,
): number {
  let goal = desired;
  if (hitDistance !== null) {
    const free = hitDistance - defaults.collisionMargin;
    if (free < goal) goal = free;
  }
  const floor = Math.min(defaults.minDistance, desired);
  if (goal < floor) goal = floor;
  if (!(current > 0) || goal <= current) return goal;
  const recovered = current + defaults.collisionRecoverSpeed * Math.max(dt, 0);
  return recovered < goal ? recovered : goal;
}
