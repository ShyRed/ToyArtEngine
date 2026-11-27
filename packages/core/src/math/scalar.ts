/**
 * Scalar helpers (CORE-09): clamping, interpolation, damping and angles.
 *
 * @module
 */

const TWO_PI = Math.PI * 2;

/** `value` limited to [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Linear interpolation: a at t = 0, b at t = 1 (t is not clamped). */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Where `value` lies between a and b: 0 at a, 1 at b (not clamped). 0 when a === b. */
export function inverseLerp(a: number, b: number, value: number): number {
  return a === b ? 0 : (value - a) / (b - a);
}

/** Map `value` from [inMin, inMax] to [outMin, outMax] (not clamped). */
export function remap(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
): number {
  return lerp(outMin, outMax, inverseLerp(inMin, inMax, value));
}

/** Frame-rate independent exponential approach; lambda in 1/s. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

/** Degrees to radians. */
export function degToRad(degrees: number): number {
  return degrees * (Math.PI / 180);
}

/** Radians to degrees. */
export function radToDeg(radians: number): number {
  return radians * (180 / Math.PI);
}

/** Wrap to (-PI, PI]. */
export function wrapAngle(radians: number): number {
  let wrapped = radians % TWO_PI;
  if (wrapped <= -Math.PI) wrapped += TWO_PI;
  else if (wrapped > Math.PI) wrapped -= TWO_PI;
  return wrapped;
}
