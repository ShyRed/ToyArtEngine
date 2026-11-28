/**
 * Toy locomotion curves (ANI-09, M03 contract §10.3): procedural hop-walk, waddle and roll for rigid
 * toys without skeletons. Pure functions; `animation.feel` measures the horizontal speed from
 * `transform.position` deltas per Tick and keeps the step phase in `toyLocomotion.phase`.
 *
 * @module
 */

import { clamp, effectiveScale, smoothstep } from "./feel_amounts.ts";

/** The Y scale of a hop at foot contact (at exaggeration 1). */
export const HOP_CONTACT_SQUASH = 0.95;
/** Below this speed (m/s) locomotion is off; it fades in up to {@link LOCOMOTION_FULL_AMPLITUDE_SPEED}. */
export const LOCOMOTION_MIN_SPEED = 0.1;
/** At and above this speed (m/s) locomotion has its full amplitude. */
export const LOCOMOTION_FULL_AMPLITUDE_SPEED = 0.4;

const RAD_TO_DEG = 180 / Math.PI;
/** Smallest `fullSpeed` divided by (m/s). */
const MIN_FULL_SPEED = 1e-6;

/**
 * Step phase advance of one Tick: `stepHz · dt · clamp(speed / fullSpeed, 0, 1)`, so steps reach
 * `stepHz` at `fullSpeed` and never go faster (Storybook: 7 Hz at its 7 m/s run). One step is one
 * phase unit.
 */
export function stepPhaseDelta(
  stepHz: number,
  speed: number,
  fullSpeed: number,
  dt: number,
): number {
  return stepHz * dt * clamp(speed / Math.max(fullSpeed, MIN_FULL_SPEED), 0, 1);
}

/** Locomotion amplitude `smoothstep(0.1, 0.4, speed)`: 0 when standing, 1 from 0.4 m/s. */
export function locomotionAmplitude(speed: number): number {
  return smoothstep(LOCOMOTION_MIN_SPEED, LOCOMOTION_FULL_AMPLITUDE_SPEED, speed);
}

/** Hop lift (m): `hopHeight_eff · |sin(π · phase)| · amplitude` (one hop per step). */
export function hopLiftM(hopHeightEff: number, phase: number, amplitude: number): number {
  return hopHeightEff * Math.abs(Math.sin(Math.PI * phase)) * amplitude;
}

/**
 * Hop contact squash (Y scale before volume preservation): 0.95 at foot contact, 1 at the top of
 * the hop, scaled by `E · amount · amplitude`.
 */
export function hopContactScaleY(
  strength: number,
  amount: number,
  phase: number,
  amplitude: number,
): number {
  const contact = 1 - Math.abs(Math.sin(Math.PI * phase));
  return effectiveScale(HOP_CONTACT_SQUASH, strength, amount * amplitude * contact);
}

/** Waddle roll (deg about the toy's forward axis): `waddleDeg_eff · sin(2π · phase) · amplitude`. */
export function waddleRollDeg(waddleDegEff: number, phase: number, amplitude: number): number {
  return waddleDegEff * Math.sin(2 * Math.PI * phase) * amplitude;
}

/**
 * Roll angle (deg) for rolling `distance` metres: `distance / radius` in radians, or
 * `distance · rollDegPerMeter` when `rollDegPerMeter > 0`.
 */
export function rollAngleDeg(distance: number, radius: number, rollDegPerMeter: number): number {
  if (rollDegPerMeter > 0) return distance * rollDegPerMeter;
  return radius > 0 ? (distance / radius) * RAD_TO_DEG : 0;
}

/** `x` wrapped into `[0, period)`. */
export function wrap(x: number, period: number): number {
  const r = x % period;
  return r < 0 ? r + period : r;
}
