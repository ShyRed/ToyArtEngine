/**
 * Three-quarter camera pose (REN-04): pure camera math, headless-testable.
 *
 * Conventions (core `quat` yaw convention): at yaw 0 the camera looks toward -Z, so it sits on the
 * +Z side of the aim point; positive yaw turns it counterclockwise seen from above. Pitch is the
 * angle of the view direction below the horizon, and `distance` is measured along the view
 * direction.
 *
 * @module
 */

import { degToRad, type Vec3 } from "@toyart/core";
import type { StylePreset } from "@toyart/style";

/** Camera position and look-at point (float64, World Positions) for an aim point, from style.camera and the camera Component. */
export function threeQuarterPose(
  out: { position: Vec3; target: Vec3 },
  aim: Readonly<Vec3>,
  camera: Readonly<StylePreset["camera"]>,
  zoom: number,
  extraYawDeg: number,
): void {
  const yaw = degToRad(camera.yawDeg + extraYawDeg);
  const pitch = degToRad(camera.pitchDeg);
  const distance = camera.distance * zoom;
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
