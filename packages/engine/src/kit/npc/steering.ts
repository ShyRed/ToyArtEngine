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
  /** The current heading (radians); `wander` reads it as the base direction. */
  readonly headingRad: number;
}

/** Full speed toward `to`. */
export function seek(_out: Vec2, _from: Vec3, _to: Vec3, _params: SteeringParams): void {
  throw new Error("not implemented: seek");
}

/** Full speed away from `to`. */
export function flee(_out: Vec2, _from: Vec3, _to: Vec3, _params: SteeringParams): void {
  throw new Error("not implemented: flee");
}

/** Toward `to`, slowing inside `slowRadiusM` and stopping inside `arriveRadiusM`. */
export function arrive(_out: Vec2, _from: Vec3, _to: Vec3, _params: ArriveParams): void {
  throw new Error("not implemented: arrive");
}

/** A seeded random walk around the heading; `to` (home) pulls it back when far. */
export function wander(_out: Vec2, _from: Vec3, _to: Vec3, _params: WanderParams): void {
  throw new Error("not implemented: wander");
}
