/**
 * Exaggeration and motionScale math shared by every feel curve (M03 contract §10.3, first rule).
 *
 * The profile stores doc amounts at exaggeration 1. A curve turns them into effective amounts with
 * the strength `E = exaggeration · motionScale`: a scale factor `s` becomes `1 + (s − 1) · E ·
 * amount`, angles and offsets are multiplied by `E`, and the final Y scale is clamped to
 * `squashClamp` (except during a pickup). Idle and cutout amplitudes are already per preset, so
 * they scale by `motionScale` only. Pure functions.
 *
 * @module
 */

/** The strength `E = exaggeration · motionScale` (Diorama 0.6, Storybook 1.0; halved by "reduceMotion"). */
export function feelStrength(exaggeration: number, motionScale: number): number {
  return exaggeration * motionScale;
}

/** The effective scale factor of a doc factor `s` at strength `E` and per-Entity multiplier `amount`. */
export function effectiveScale(s: number, strength: number, amount = 1): number {
  return 1 + (s - 1) * strength * amount;
}

/** `y` clamped to `[min, max]` (the profile's `squashClamp`). */
export function clampScaleY(y: number, min: number, max: number): number {
  return Math.min(Math.max(y, min), max);
}

/** The X and Z scale that keeps the volume of a Y scale `y`: `1/√y` (volume preservation). */
export function volumeKeepingXZ(y: number): number {
  return y > 0 ? 1 / Math.sqrt(y) : 1;
}

/**
 * Landing intensity `k = clamp((speed − minSpeed) / (fullSpeed − minSpeed), 0, 1)`; engine glue
 * passes it as the `squash()` intensity (§12.4).
 */
export function landingIntensity(speed: number, minSpeed: number, fullSpeed: number): number {
  const span = fullSpeed - minSpeed;
  if (!(span > 0)) return speed >= fullSpeed ? 1 : 0;
  const k = (speed - minSpeed) / span;
  return k < 0 ? 0 : k > 1 ? 1 : k;
}

/** `smoothstep(edge0, edge1, x)`: 0 below edge0, 1 above edge1, a smooth Hermite ramp between. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = (x - edge0) / (edge1 - edge0);
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
}

/** Shortest duration (s) {@link unitProgress} divides by. */
const MIN_DURATION_S = 1e-9;

/**
 * Progress `x / duration` clamped to 0..1; a zero duration jumps to 1 right after its start. Pure
 * arithmetic on purpose: measured on V8, curves whose progress came from branches returning the
 * literals 0 and 1 boxed their results even when inlined (PERF-05).
 */
export function unitProgress(x: number, duration: number): number {
  return Math.min(Math.max(x / Math.max(duration, MIN_DURATION_S), 0), 1);
}

/**
 * `x` clamped to `[min, max]`. Math.min/max on purpose: a conditional that returns a bound loaded
 * from a Component field makes V8 box the other branch (measured, PERF-05).
 */
export function clamp(x: number, min: number, max: number): number {
  return Math.min(Math.max(x, min), max);
}
