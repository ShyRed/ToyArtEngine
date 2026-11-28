/**
 * Per-step Rapier work on bodies (M02 contract §4.3, §6.2): driven bodies (kinematic kinds) get
 * the velocity that reaches their target pose exactly at the end of the step, and the one-way
 * cache of awake dynamic bodies is filled for the contact hook. Allocation-free.
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";
import { zeroLocked } from "../sync/axis_locks.ts";
import { verticalBounds } from "./one_way.ts";
import type { RapierSlot } from "./rapier_slots.ts";
import { FloatQuat, FloatVec3 } from "../sync/float_vectors.ts";

const current: Vec3 = new FloatVec3();
const currentRotation: Quat = new FloatQuat();
const velocity: Vec3 = new FloatVec3();
const angular: Vec3 = new FloatVec3();
const bounds = { min: 0, max: 0 };

/**
 * `v = (target − current) / dt`, `ω = axisAngle(target · current⁻¹) / dt`, locked components zeroed.
 * The next velocity is computed from the actual pose, so integration error never accumulates.
 */
export function driveBody(slot: RapierSlot, timestep: number): void {
  const body = slot.body;
  if (body === null) return;
  body.translation(current);
  velocity.x = (slot.target.x - current.x) / timestep;
  velocity.y = (slot.target.y - current.y) / timestep;
  velocity.z = (slot.target.z - current.z) / timestep;
  zeroLocked(velocity, slot.lockTranslation);
  body.setLinvel(velocity, true);
  body.rotation(currentRotation);
  rotationVelocity(slot.targetRotation, currentRotation, timestep, angular);
  zeroLocked(angular, slot.lockRotation);
  body.setAngvel(angular, true);
}

/** Settle: the driven body stays where it is (target = previous target = current pose, v = 0). */
export function holdDrivenBody(slot: RapierSlot): void {
  const body = slot.body;
  if (body === null) return;
  body.translation(current);
  body.rotation(currentRotation);
  copy(slot.target, current);
  copy(slot.previousTarget, current);
  copyQuat(slot.targetRotation, currentRotation);
  copyQuat(slot.previousTargetRotation, currentRotation);
  velocity.x = velocity.y = velocity.z = 0;
  body.setLinvel(velocity, true);
  body.setAngvel(velocity, true);
}

/** Angular velocity (rad/s, world axes) turning `from` into `to` within `dt`. */
export function rotationVelocity(
  to: Readonly<Quat>,
  from: Readonly<Quat>,
  dt: number,
  out: Vec3,
): Vec3 {
  // d = to · from⁻¹
  let x = to.w * -from.x + to.x * from.w + to.y * -from.z - to.z * -from.y;
  let y = to.w * -from.y - to.x * -from.z + to.y * from.w + to.z * -from.x;
  let z = to.w * -from.z + to.x * -from.y - to.y * -from.x + to.z * from.w;
  let w = to.w * from.w - to.x * -from.x - to.y * -from.y - to.z * -from.z;
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const s = Math.sqrt(x * x + y * y + z * z);
  if (s < 1e-12) {
    out.x = out.y = out.z = 0;
    return out;
  }
  const angle = 2 * Math.atan2(s, w);
  const k = angle / (s * dt);
  out.x = x * k;
  out.y = y * k;
  out.z = z * k;
  return out;
}

/** Vertical velocity and bottom of every awake dynamic body, for the one-way hook (§6.2). */
export function fillOneWayCache(list: readonly RapierSlot[]): void {
  for (let i = 0; i < list.length; i++) {
    const slot = list[i];
    const body = slot.body;
    if (!slot.dynamic || body === null || slot.collider === null || body.isSleeping()) continue;
    body.linvel(velocity);
    slot.cacheVy = velocity.y;
    slot.collider.translation(current);
    slot.collider.rotation(currentRotation);
    slot.cacheBottom = verticalBounds(slot, current, currentRotation, bounds).min;
  }
}

function copy(out: Vec3, from: Readonly<Vec3>): void {
  out.x = from.x;
  out.y = from.y;
  out.z = from.z;
}

function copyQuat(out: Quat, from: Readonly<Quat>): void {
  out.x = from.x;
  out.y = from.y;
  out.z = from.z;
  out.w = from.w;
}
