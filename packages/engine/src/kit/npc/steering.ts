/**
 * Steering (M16 contract §9): pure functions that write a move direction on the XZ plane (`out.x` =
 * world x, `out.y` = world z, length ≤ `speed`), which the NPC brain writes to
 * `characterIntent.move` (or uses to move the transform without a controller). Allocation-free.
 *
 * @module
 */

import type { Vec2, Vec3 } from "@toyart/core";

/** Parameters of {@link seek} and {@link flee}. */
export interface SteeringParams {
  /** 0–1 of the controller's max speed (the length of `out`). */
  readonly speed: number;
}

/** Parameters of {@link arrive}. */
export interface ArriveParams extends SteeringParams {
  /** Within this distance the speed ramps down linearly (m). */
  readonly slowRadiusM: number;
  /** Within this distance `out` is zero (m). */
  readonly arriveRadiusM: number;
}

/** Parameters of {@link wander}. */
export interface WanderParams extends SteeringParams {
  /** The Entity's seeded stream (from `ctx.random`): a float in [0, 1) per call. */
  readonly random: { float(): number };
  /** Most change of heading per call (radians). */
  readonly jitterRad: number;
  /** The current heading (radians, 0 = +x, π/2 = +z); `wander` reads it as the base direction. */
  readonly headingRad: number;
  /** Beyond this distance from `to` (home) the walk turns fully back toward it (m); default 6. */
  readonly leashM?: number;
}

/** The TUNED steering numbers. */
export const STEERING_DEFAULTS: Readonly<{
  /** `wander`'s default leash around home (m). */
  wanderLeashM: 6;
  /** Below this distance a direction is undefined and `out` is zero (m). */
  epsilonM: 1e-6;
}> = Object.freeze({ wanderLeashM: 6, epsilonM: 1e-6 });

/** Writes `length` along (dx, dz) normalized into `out`, or zero for a null direction. */
function along(out: Vec2, dx: number, dz: number, length: number): void {
  const distance = Math.hypot(dx, dz);
  if (distance < STEERING_DEFAULTS.epsilonM || length <= 0) {
    out.x = 0;
    out.y = 0;
    return;
  }
  out.x = (dx / distance) * length;
  out.y = (dz / distance) * length;
}

/** Full speed toward `to`. */
export function seek(out: Vec2, from: Vec3, to: Vec3, params: SteeringParams): void {
  along(out, to.x - from.x, to.z - from.z, params.speed);
}

/** Full speed away from `to`. */
export function flee(out: Vec2, from: Vec3, to: Vec3, params: SteeringParams): void {
  along(out, from.x - to.x, from.z - to.z, params.speed);
}

/** Toward `to`, slowing inside `slowRadiusM` and stopping inside `arriveRadiusM`. */
export function arrive(out: Vec2, from: Vec3, to: Vec3, params: ArriveParams): void {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= params.arriveRadiusM) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const slow = Math.max(params.slowRadiusM, STEERING_DEFAULTS.epsilonM);
  along(out, dx, dz, params.speed * Math.min(1, distance / slow));
}

/**
 * A seeded random walk around the heading: the heading turns by up to ±`jitterRad` per call, and
 * the farther from `to` (home), the more the direction bends back toward it (fully at `leashM`).
 * The new heading is `atan2(out.y, out.x)`.
 */
export function wander(out: Vec2, from: Vec3, to: Vec3, params: WanderParams): void {
  const heading = params.headingRad + (params.random.float() * 2 - 1) * params.jitterRad;
  let dx = Math.cos(heading);
  let dz = Math.sin(heading);
  const homeX = to.x - from.x;
  const homeZ = to.z - from.z;
  const distance = Math.hypot(homeX, homeZ);
  if (distance > STEERING_DEFAULTS.epsilonM) {
    const pull = Math.min(1, distance / (params.leashM ?? STEERING_DEFAULTS.wanderLeashM));
    const weight = pull * pull;
    dx = dx * (1 - weight) + (homeX / distance) * weight;
    dz = dz * (1 - weight) + (homeZ / distance) * weight;
  }
  if (Math.hypot(dx, dz) < STEERING_DEFAULTS.epsilonM) {
    dx = Math.cos(heading);
    dz = Math.sin(heading);
  }
  along(out, dx, dz, params.speed);
}
