/**
 * Platform carry (PHY-13; M02 contract §6.1), pure: how far a driven body (a moving platform)
 * carries a point standing on it during one Tick, and the carrier's velocity at that point.
 *
 * Pose 0 is the carrier's previous target (the pose Rapier holds at the start of the Tick), pose 1
 * this Tick's target. Both functions write into `out` and allocate nothing (module scratch only),
 * so `physics.controllers` can call them for every rider every Tick (PERF-05).
 *
 * @module
 */

import { type Quat, quat, type Vec3, vec3 } from "@toyart/core";
import { FloatQuat, FloatVec3 } from "../sync/float_vectors.ts";

const scratchDelta: Quat = new FloatQuat();
const scratchInverse: Quat = new FloatQuat();
const scratchRelative: Vec3 = new FloatVec3();

/** Rigid pose delta of a carrier applied to point p: c1 + q1·q0⁻¹·(p − c0) − p (pose 0 = previous target, 1 = this Tick's target). */
export function carryDelta(
  out: Vec3,
  p: Readonly<Vec3>,
  c0: Readonly<Vec3>,
  q0: Readonly<Quat>,
  c1: Readonly<Vec3>,
  q1: Readonly<Quat>,
): Vec3 {
  carrierRotationDelta(scratchDelta, q0, q1);
  vec3.sub(scratchRelative, p, c0);
  vec3.applyQuat(scratchRelative, scratchRelative, scratchDelta);
  const px = p.x;
  const py = p.y;
  const pz = p.z;
  out.x = c1.x + scratchRelative.x - px;
  out.y = c1.y + scratchRelative.y - py;
  out.z = c1.z + scratchRelative.z - pz;
  return out;
}

/** carryDelta / dt: the carrier's velocity at p this Tick. */
export function carrierVelocity(
  out: Vec3,
  p: Readonly<Vec3>,
  c0: Readonly<Vec3>,
  q0: Readonly<Quat>,
  c1: Readonly<Vec3>,
  q1: Readonly<Quat>,
  dt: number,
): Vec3 {
  carryDelta(out, p, c0, q0, c1, q1);
  out.x /= dt;
  out.y /= dt;
  out.z /= dt;
  return out;
}

/** Internal: the rotation q1·q0⁻¹ that takes pose 0 to pose 1 (unit quaternions), into `out`. */
export function carrierRotationDelta(out: Quat, q0: Readonly<Quat>, q1: Readonly<Quat>): Quat {
  quat.conjugate(scratchInverse, q0);
  return quat.multiply(out, q1, scratchInverse);
}

/** Internal: the yaw (radians, about +Y) of the carrier's rotation this Tick (planar riders turn by it). */
export function carrierYawDelta(q0: Readonly<Quat>, q1: Readonly<Quat>): number {
  carrierRotationDelta(scratchDelta, q0, q1);
  return quat.yawOf(scratchDelta);
}
