/**
 * Blend space weights (ANI-05, M04 §13.2): pure, allocation-free functions shared by the animator
 * and its tests.
 *
 * The public functions take the blend position as arguments; the animator calls the `*Into`
 * variants, which read it from a {@link BlendInput} holder instead, because V8 boxes a double passed
 * to a call it does not inline (PERF-05). Both share one implementation.
 *
 * @module
 */

/** Slowest and fastest playback rate a `nativeSpeed` point may reach. */
const MIN_RATE = 0.5;
const MAX_RATE = 1.6;

/** The blend position (x for 1D; x, y for 2D) and the blend speed, passed by holder. */
export class BlendInput {
  x = 0;
  y = 0;
  /** blend1d: the param value; blend2d: |(x, y)|. */
  speed = 0;
}

const input = new BlendInput();

/** 1D: points sorted by `at` (compile rejects unsorted or duplicate `at`, TAE5009); below the first / above the last -> that point 1; else linear between the two neighbors. */
export function blend1dWeights(at: ArrayLike<number>, value: number, out: Float64Array): void {
  input.x = value;
  blend1dInto(at, input, out);
}

/** {@link blend1dWeights} with the value in `position.x`. */
export function blend1dInto(at: ArrayLike<number>, position: BlendInput, out: Float64Array): void {
  const value = position.x;
  const count = at.length;
  for (let i = 0; i < count; i++) out[i] = 0;
  if (count === 0) return;
  if (!(value > at[0])) {
    out[0] = 1;
    return;
  }
  if (value >= at[count - 1]) {
    out[count - 1] = 1;
    return;
  }
  for (let i = 1; i < count; i++) {
    if (value > at[i]) continue;
    const t = (value - at[i - 1]) / (at[i] - at[i - 1]);
    out[i - 1] = 1 - t;
    out[i] = t;
    return;
  }
}

/**
 * 2D freeform-cartesian gradient bands: for each point i,
 *   w_i = min over j != i of clamp01(1 - ((p - p_i) · (p_j - p_i)) / |p_j - p_i|^2),
 * then normalized to sum 1. If every w_i is 0 (cannot happen inside the convex hull; guards float
 * error outside it), the nearest point gets 1. An exact hit on p_i gives w_i = 1. Compile rejects
 * fewer than 2 points or two equal points (TAE5009).
 */
export function blend2dWeights(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  x: number,
  y: number,
  out: Float64Array,
): void {
  input.x = x;
  input.y = y;
  blend2dInto(xs, ys, input, out);
}

/** {@link blend2dWeights} with the position in `position.x`, `position.y`. */
export function blend2dInto(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  position: BlendInput,
  out: Float64Array,
): void {
  const x = position.x;
  const y = position.y;
  const count = xs.length;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    let weight = 1;
    for (let j = 0; j < count && weight > 0; j++) {
      if (j === i) continue;
      const dx = xs[j] - xs[i];
      const dy = ys[j] - ys[i];
      const lengthSquared = dx * dx + dy * dy;
      const band = 1 - ((x - xs[i]) * dx + (y - ys[i]) * dy) / lengthSquared;
      const clamped = band < 0 ? 0 : band > 1 ? 1 : band;
      if (clamped < weight) weight = clamped;
    }
    out[i] = weight;
    sum += weight;
  }
  if (sum > 0) {
    for (let i = 0; i < count; i++) out[i] /= sum;
    return;
  }
  let nearest = 0;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < count; i++) {
    const distance = (x - xs[i]) ** 2 + (y - ys[i]) ** 2;
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = i;
    }
    out[i] = 0;
  }
  if (count > 0) out[nearest] = 1;
}

/** Playback rate of one point: nativeSpeed ? clamp(blendSpeed / nativeSpeed, 0.5, 1.6) : 1. */
export function blendPointRate(blendSpeed: number, nativeSpeed: number | undefined): number {
  if (nativeSpeed === undefined || !(nativeSpeed > 0)) return 1;
  const rate = blendSpeed / nativeSpeed;
  return rate < MIN_RATE ? MIN_RATE : rate > MAX_RATE ? MAX_RATE : rate;
}

/**
 * {@link blendPointRate} of every point into `out`, with the blend speed in `position.speed` and
 * `nativeSpeeds[i]` 0 meaning "none" (rate 1).
 */
export function blendRatesInto(
  nativeSpeeds: Float64Array,
  position: BlendInput,
  out: Float64Array,
): void {
  const speed = position.speed;
  for (let i = 0; i < nativeSpeeds.length; i++) {
    const native = nativeSpeeds[i];
    if (!(native > 0)) {
      out[i] = 1;
      continue;
    }
    const rate = speed / native;
    out[i] = rate < MIN_RATE ? MIN_RATE : rate > MAX_RATE ? MAX_RATE : rate;
  }
}
