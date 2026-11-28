/**
 * Horizontal movement and facing of Character Controllers (PHY-09, PHY-11, PHY-12; M02 contract
 * §5.2, §5.5 steps 1, 4 and 10): the stick clamp, the wish velocity per mode (platformer X axis,
 * camera-relative XZ in the planar modes, optional 8-direction snap), acceleration toward the wish
 * and the facing turn. Pure functions over plain objects.
 *
 * Yaw convention (as `quat.fromYaw`/`quat.yawOf`): yaw θ faces (−sin θ, 0, −cos θ), so yaw 0 faces
 * −Z and yaw −90° faces +X. The `move` frame of yaw θ has right = (cos θ, 0, −sin θ) and forward =
 * the facing of θ, so with `moveYawDeg` 0, `move.x` is +X and `move.y` is −Z.
 *
 * Allocation (PERF-05): the per-Tick helpers take objects and read their numbers from fields, and
 * write results into fields, because a fractional number passed to or returned from a call V8 does
 * not inline is boxed (a heap allocation).
 *
 * @module
 */

import type { Vec2, Vec3 } from "@toyart/core";
import type { CharacterStateData, MovementKnobs } from "./step_context.ts";

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const EIGHTH = Math.PI / 4;

/** The fixed delta a helper integrates over (`CharacterRuntime` or the step environment). */
export interface StepDelta {
  readonly dt: number;
}

/** `move` clamped to length 1 into `out` (longer input is normalized; NaN reads as 0). */
export function clampMove(out: Vec2, move: Readonly<Vec2>): Vec2 {
  const x = Number.isFinite(move.x) ? move.x : 0;
  const y = Number.isFinite(move.y) ? move.y : 0;
  const length = Math.sqrt(x * x + y * y);
  if (length > 1) {
    out.x = x / length;
    out.y = y / length;
  } else {
    out.x = x;
    out.y = y;
  }
  return out;
}

/**
 * The wish velocity of §5.2 into `out` (m/s, y always 0): platformer `move.x · maxSpeed` along +X;
 * planar modes `move` rotated by `intent.moveYawDeg` into XZ, snapped to 45° steps with
 * `directions: "eight"`, times `maxSpeed`. `lockZ` zeroes the Z component.
 */
export function wishVelocity(
  out: Vec3,
  knobs: Readonly<MovementKnobs>,
  move: Readonly<Vec2>,
  intent: Readonly<{ moveYawDeg: number }>,
  lockZ: boolean,
): Vec3 {
  const maxSpeed = knobs.ground.maxSpeed;
  out.y = 0;
  if (knobs.mode === "platformer") {
    out.x = move.x * maxSpeed;
    out.z = 0;
    return out;
  }
  const yaw = intent.moveYawDeg * DEG;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  // right · move.x + forward · move.y, with right = (cos, 0, -sin) and forward = (-sin, 0, -cos).
  let x = cos * move.x - sin * move.y;
  let z = -sin * move.x - cos * move.y;
  if (knobs.ground.directions === "eight" && (x !== 0 || z !== 0)) {
    const length = Math.sqrt(x * x + z * z);
    const angle = Math.round(Math.atan2(z, x) / EIGHTH) * EIGHTH;
    x = Math.cos(angle) * length;
    z = Math.sin(angle) * length;
  }
  out.x = x * maxSpeed;
  out.z = lockZ ? 0 : z * maxSpeed;
  return out;
}

/**
 * §5.5 step 4: moves the horizontal part of `velocity` toward `wish` by at most `rate · dt`. On the
 * ground the rate is `acceleration` (wish nonzero and not against the velocity),
 * `turnAcceleration` (wish against the velocity) or `deceleration` (no wish); in the air
 * `air.acceleration` / `air.deceleration`. Platformer: X only; planar modes: the XZ vector.
 */
export function accelerateHorizontal(
  velocity: Vec3,
  wish: Readonly<Vec3>,
  knobs: Readonly<MovementKnobs>,
  grounded: boolean,
  delta: StepDelta,
): void {
  const wishing = wish.x !== 0 || wish.z !== 0;
  const against = velocity.x * wish.x + velocity.z * wish.z < 0;
  let rate: number;
  if (grounded) {
    rate = !wishing
      ? knobs.ground.deceleration
      : (against ? knobs.ground.turnAcceleration : knobs.ground.acceleration);
  } else {
    rate = wishing ? knobs.air.acceleration : knobs.air.deceleration;
  }
  const step = rate * delta.dt;
  if (knobs.mode === "platformer") {
    const current = velocity.x;
    const target = wish.x;
    if (current < target) velocity.x = Math.min(current + step, target);
    else if (current > target) velocity.x = Math.max(current - step, target);
    return;
  }
  const dx = wish.x - velocity.x;
  const dz = wish.z - velocity.z;
  const distance = Math.sqrt(dx * dx + dz * dz);
  if (distance <= step) {
    velocity.x = wish.x;
    velocity.z = wish.z;
  } else {
    velocity.x += (dx / distance) * step;
    velocity.z += (dz / distance) * step;
  }
}

/** Facing inputs of one Tick: the fixed delta and the carrier's yaw delta in degrees (0 without carrier). */
export interface FacingStep extends StepDelta {
  readonly carrierYawDeg: number;
}

/**
 * §5.5 step 10 on `state.facingYawDeg`. Carried planar characters first turn with the carrier.
 * The target is §5.2's: platformer ±90° from the sign of the wish (−90° faces +X), keeping the side
 * it faces when there is no wish; planar modes the wish direction, else the current facing. The
 * facing then turns toward the target along the shorter arc by at most `turnSpeedDegPerS · dt`
 * (0 = snap), wrapped to (−180°, 180°].
 */
export function updateFacing(
  state: CharacterStateData,
  knobs: Readonly<MovementKnobs>,
  wish: Readonly<Vec3>,
  step: FacingStep,
): void {
  let facing = state.facingYawDeg;
  if (knobs.mode !== "platformer") facing += step.carrierYawDeg;
  let target: number;
  if (knobs.mode === "platformer") {
    if (wish.x > 0) target = -90;
    else if (wish.x < 0) target = 90;
    else target = -Math.sin(facing * DEG) >= 0 ? -90 : 90;
  } else if (wish.x === 0 && wish.z === 0) {
    target = facing;
  } else {
    target = Math.atan2(-wish.x, -wish.z) * RAD;
  }
  // Shorter-arc difference in (-180, 180].
  let difference = (target - facing) % 360;
  if (difference <= -180) difference += 360;
  else if (difference > 180) difference -= 360;
  const maxStep = knobs.ground.turnSpeedDegPerS * step.dt;
  if (!(maxStep > 0) || Math.abs(difference) <= maxStep) facing = target;
  else facing += difference > 0 ? maxStep : -maxStep;
  facing %= 360;
  if (facing <= -180) facing += 360;
  else if (facing > 180) facing -= 360;
  if (state.facingYawDeg !== facing) state.facingYawDeg = facing;
}

/** Unit facing direction of a yaw (degrees) into `out` (y = 0). */
export function facingDirection(out: Vec3, facingYawDeg: number): Vec3 {
  const yaw = facingYawDeg * DEG;
  out.x = -Math.sin(yaw);
  out.y = 0;
  out.z = -Math.cos(yaw);
  return out;
}
