/**
 * Spring secondary motion (ANI-03, M03 contract §10.3): lean into movement and back on skids,
 * jiggle of the vertical scale, and follow-through of child parts. Pure functions over plain
 * objects; springs step through core's `springStep`.
 *
 * Tilts are **ground rotation vectors** in degrees: `x` is the rotation about world +X and `y` the
 * rotation about world +Z. A tilt "toward" a horizontal direction `d` rotates about `up × d`, which
 * moves the top of the toy toward `d`. `animation.feel` converts tilts to the Entity's local frame.
 *
 * @module
 */

import { type SpringParams, springStep, type Vec2, type Vec3 } from "@toyart/core";
import { clamp } from "./feel_amounts.ts";
import { SpringScratch } from "./feel_scratch.ts";

/** A skid needs a horizontal acceleration above this (m/s²) ... */
export const SKID_ACCELERATION = 15;
/** ... pointing against the velocity: cos(angle between them) below this. */
export const SKID_DOT = -0.5;
/** Jiggle kick per unit of vertical acceleration (`Δvy / dt · 0.01`). */
export const JIGGLE_KICK = 0.01;
/** Follow-through tilt per unit of parent acceleration, deg per m/s². */
export const FOLLOW_THROUGH_DEG_PER_ACCEL = 1.5;

/** Horizontal speeds below this (m/s) have no direction. */
const MIN_SPEED = 1e-6;

/** `out` = the tilt of `angleDeg` toward the horizontal direction `(dx, dz)` (0 without a direction). */
export function tiltToward(out: Vec2, dx: number, dz: number, angleDeg: number): Vec2 {
  const length = Math.sqrt(dx * dx + dz * dz);
  if (!(length > MIN_SPEED)) {
    out.x = 0;
    out.y = 0;
    return out;
  }
  // up × (dx, 0, dz) = (dz, 0, -dx).
  out.x = angleDeg * dz / length;
  out.y = -angleDeg * dx / length;
  return out;
}

/**
 * Lean target (ground tilt, deg): `maxDeg_eff · clamp(speed / fullSpeed, 0, 1)` toward the
 * horizontal velocity; during a skid (horizontal acceleration above 15 m/s² against the velocity,
 * cos < −0.5) `skidDeg_eff` backward instead.
 */
export function leanTarget(
  out: Vec2,
  velocity: Readonly<Vec3>,
  acceleration: Readonly<Vec3>,
  maxDegEff: number,
  skidDegEff: number,
  fullSpeed: number,
): Vec2 {
  const speed = Math.sqrt(velocity.x * velocity.x + velocity.z * velocity.z);
  const accel = Math.sqrt(acceleration.x * acceleration.x + acceleration.z * acceleration.z);
  const along = acceleration.x * velocity.x + acceleration.z * velocity.z;
  const cos = accel > 0 && speed > 0 ? along / (accel * speed) : 0;
  const skid = accel > SKID_ACCELERATION && cos < SKID_DOT;
  const share = clamp(speed / Math.max(fullSpeed, MIN_SPEED), 0, 1);
  // tiltToward gives no tilt below MIN_SPEED (no direction).
  return tiltToward(out, velocity.x, velocity.z, skid ? -skidDegEff : maxDegEff * share);
}

/**
 * Follow-through target (ground tilt, deg): the part lags behind its parent's horizontal
 * acceleration, `−clamp(|a| · 1.5 deg/(m/s²), 0, maxDeg) · E` toward the acceleration.
 */
export function followThroughTarget(
  out: Vec2,
  parentAcceleration: Readonly<Vec3>,
  maxDeg: number,
  strength: number,
): Vec2 {
  const ax = parentAcceleration.x;
  const az = parentAcceleration.z;
  const accel = Math.sqrt(ax * ax + az * az);
  const angle = Math.min(accel * FOLLOW_THROUGH_DEG_PER_ACCEL, maxDeg) * strength;
  return tiltToward(out, ax, az, -angle);
}

/** Scratch spring state for {@link springStep2} (Systems run synchronously). */
const axis = new SpringScratch();

/**
 * Step a 2D spring (`value` and `velocity` per axis) toward `target` by `clock.dt` seconds, in
 * place, with core `springStep`. The time step comes in an object so the hot path passes no bare
 * number to this call.
 */
export function springStep2(
  value: Vec2,
  velocity: Vec2,
  target: Readonly<Vec2>,
  params: Readonly<SpringParams>,
  clock: { readonly dt: number },
): void {
  const dt = clock.dt;
  axis.value = value.x;
  axis.velocity = velocity.x;
  springStep(axis, target.x, params, dt);
  value.x = axis.value;
  velocity.x = axis.velocity;
  axis.value = value.y;
  axis.velocity = velocity.y;
  springStep(axis, target.y, params, dt);
  value.y = axis.value;
  velocity.y = axis.velocity;
}

/** The jiggle kick added to the spring velocity for a change of vertical velocity `deltaVy` over `dt`. */
export function jiggleKick(deltaVy: number, dt: number): number {
  return dt > 0 ? (deltaVy / dt) * JIGGLE_KICK : 0;
}

/** Jiggle Y scale `1 + clamp(value, ±amount) · E` (before volume preservation). */
export function jiggleScaleY(value: number, amount: number, strength: number): number {
  return 1 + clamp(value, -amount, amount) * strength;
}
