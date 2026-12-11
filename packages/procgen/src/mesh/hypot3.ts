/**
 * `hypot3`: `Math.hypot(x, y, z)` without the builtin call (M23 §9.1). Internal; pure.
 *
 * V8's `Math.hypot` (`builtins/math.tq`) is a builtin that allocates an array of the absolute
 * values per call; Mesh Detail calls it once per vertex (curvature and AO). This is the same
 * algorithm (scale by the largest magnitude, Kahan-summed squares, square root times the scale),
 * written out for three values, so it returns the same double in V8: Mesh Detail values, and the
 * Generation Cache entries built from them, do not change (`hypot3_test.ts` compares it with
 * `Math.hypot`).
 *
 * @module
 */

/** The Euclidean length of (x, y, z), equal to `Math.hypot(x, y, z)` in V8. */
export function hypot3(x: number, y: number, z: number): number {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  // NaN magnitudes compare false, so they never become the scale.
  let scale = ax > 0 ? ax : 0;
  if (ay > scale) scale = ay;
  if (az > scale) scale = az;
  if (scale === Infinity) return Infinity;
  if (x !== x || y !== y || z !== z) return NaN;
  if (scale === 0) return 0;
  // Kahan summation of the scaled squares, in argument order (the first term leaves the
  // compensation at exactly 0).
  const sx = ax / scale, sy = ay / scale, sz = az / scale;
  let sum = sx * sx;
  const second = sum + sy * sy;
  const compensation = second - sum - sy * sy;
  sum = second;
  sum += sz * sz - compensation;
  return Math.sqrt(sum) * scale;
}
