/**
 * Idle motion curves (STY-10 idle, ANI-03, M03 contract §10.3): breathing, sway, bob, collectible
 * spin and hazard pulse. Pure functions of the profile's `idle` section, the Tick time `t` (s) and
 * the Entity's phase (a fraction of a cycle, 0..1).
 *
 * Amplitudes and periods are picked inside the profile ranges by a hash of the phase, so a row of
 * identical props never moves in lockstep (principles.md §9.4). Idle amounts scale by `motionScale`
 * only (the ranges are per preset), spin speed included, so "reduceMotion" halves them all.
 *
 * @module
 */

/** Which pick inside a profile range a hash is for (each gets its own hash). */
export const IDLE_PICK = {
  breathPeriod: 1,
  swayAmplitude: 2,
  swayPeriod: 3,
  bobAmplitude: 4,
  bobPeriod: 5,
} as const;

/** 32-bit integer hash (murmur3 finalizer) of `n` mixed with `salt`, as a fraction in [0, 1). */
export function hashUnit(n: number, salt: number): number {
  let h = (n ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * The idle phase (fraction of a cycle, [0, 1)): `phase` itself when it is >= 0 (wrapped), else a
 * hash of the Entity id (`phase: -1`, the default).
 */
export function idlePhase(phase: number, entityId: number): number {
  const hashed = hashUnit(entityId, 0);
  return phase >= 0 ? phase - Math.floor(phase) : hashed;
}

/** A value inside `range` picked by a hash of `phase` (stable per phase and pick). */
export function pickInRange(
  range: readonly [number, number],
  phase: number,
  pick: number,
): number {
  const u = hashUnit(Math.floor(phase * 16777216), pick);
  return range[0] + (range[1] - range[0]) * u;
}

/** `sin(2π (t / period + phase))`, 0 for a non-positive period. */
export function cycle(t: number, period: number, phase: number): number {
  return period > 0 ? Math.sin(2 * Math.PI * (t / period + phase)) : 0;
}

/** Breathing Y scale: `1 + b · sin`, with `b = breathScale · motionScale`. */
export function breathScaleY(
  breathScale: number,
  motionScale: number,
  period: number,
  t: number,
  phase: number,
): number {
  return 1 + breathScale * motionScale * cycle(t, period, phase);
}

/** Breathing X/Z scale: `1 − b/2 · sin` (keeps the volume roughly constant). */
export function breathScaleXZ(
  breathScale: number,
  motionScale: number,
  period: number,
  t: number,
  phase: number,
): number {
  return 1 - (breathScale * motionScale / 2) * cycle(t, period, phase);
}

/** Sway roll (deg): `swayDeg · motionScale · sin`. */
export function swayRollDeg(
  swayDeg: number,
  motionScale: number,
  period: number,
  t: number,
  phase: number,
): number {
  return swayDeg * motionScale * cycle(t, period, phase);
}

/** Bob lift (m): `bobM · motionScale · sin`. */
export function bobLiftM(
  bobM: number,
  motionScale: number,
  period: number,
  t: number,
  phase: number,
): number {
  return bobM * motionScale * cycle(t, period, phase);
}

/**
 * Spin angle after one Tick (deg, wrapped to [0, 360)): linear at `spinDegPerS · motionScale`, not
 * scaled by exaggeration (225°/s = one revolution per 1.6 s).
 */
export function spinAngleDeg(
  angleDeg: number,
  spinDegPerS: number,
  motionScale: number,
  dt: number,
): number {
  const next = (angleDeg + spinDegPerS * motionScale * dt) % 360;
  return next < 0 ? next + 360 : next;
}

/** Hazard pulse uniform scale: `1 + pulseAmount · motionScale · sin(2π · pulseHz · t + 2π · phase)`. */
export function pulseScale(
  pulseAmount: number,
  motionScale: number,
  pulseHz: number,
  t: number,
  phase: number,
): number {
  return 1 + pulseAmount * motionScale * Math.sin(2 * Math.PI * (pulseHz * t + phase));
}
