/**
 * World-to-local conversions for feel rotations (M03 contract §10.3: lean and follow-through are
 * "converted to the Entity's local frame"). Allocation-free: results go into an `out` object, and
 * inputs are objects (V8 boxes a number passed to a call it does not inline).
 *
 * `feelPose.rotationDeg` holds Euler angles in degrees, XYZ order, in the Entity's local frame
 * (the toy faces −Z, +X is its right side, +Y up). Feel tilts are a few degrees, so a local
 * rotation vector in degrees is used directly as Euler angles.
 *
 * @module
 */

import type { Quat, Vec2, Vec3 } from "@toyart/core";

/**
 * `out` = `v` rotated by the inverse of the unit quaternion `q`: a world-space vector (or rotation
 * vector) expressed in the local frame of an Entity with rotation `q`. `out` may be `v`.
 */
export function worldToLocal(out: Vec3, q: Readonly<Quat>, v: Readonly<Vec3>): Vec3 {
  const x = v.x;
  const y = v.y;
  const z = v.z;
  // v' = v + w t + c × t, with c = -q.xyz (the conjugate) and t = 2 c × v.
  const cx = -q.x;
  const cy = -q.y;
  const cz = -q.z;
  const tx = 2 * (cy * z - cz * y);
  const ty = 2 * (cz * x - cx * z);
  const tz = 2 * (cx * y - cy * x);
  out.x = x + q.w * tx + (cy * tz - cz * ty);
  out.y = y + q.w * ty + (cz * tx - cx * tz);
  out.z = z + q.w * tz + (cx * ty - cy * tx);
  return out;
}

/**
 * `out` = the local Euler tilt (deg, accurate for small angles) of a ground tilt (`tilt.x` about
 * world X, `tilt.y` about world Z) for an Entity with rotation `q`.
 */
export function groundTiltToLocal(out: Vec3, q: Readonly<Quat>, tilt: Readonly<Vec2>): Vec3 {
  out.x = tilt.x;
  out.y = 0;
  out.z = tilt.y;
  return worldToLocal(out, q, out);
}
