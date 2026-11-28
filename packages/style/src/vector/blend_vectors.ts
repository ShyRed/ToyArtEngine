/**
 * The blend math of the Style Vector (M03 contract §4.3), allocation-free.
 *
 * - {@link lerpMasked}: one Style Layer or override on top of the value below it.
 * - {@link weightedMean}: the base of a Preset Blend (circular mean for angles, branch-local DoF).
 * - {@link lerpVectors}: previous -> current interpolation and base transitions.
 *
 * Scalars, weights and OKLab color components lerp linearly; angles (degrees) take the shortest
 * path, `d = ((x - v + 540) mod 360) - 180`.
 *
 * Weights travel as a {@link BlendWeight} cell (a one-element Float64Array), never as a bare
 * number or an object field: V8 boxes a double that crosses a call it does not inline or that is
 * stored into an object property, which would allocate on every Tick (core's `ease()` hands its
 * value through the `curveIO` array for the same reason).
 *
 * @module
 */

import {
  BRANCH_TAG_OFFSET,
  FLOAT_BRANCH,
  FLOAT_KIND,
  KIND_ANGLE,
  KIND_WEIGHT,
} from "./channel_tables.ts";

/** A blend weight in element 0 of a one-element Float64Array (see the module doc). */
export type BlendWeight = Readonly<Float64Array>;

/** A new weight cell holding `value` (allocates; create once, then write element 0). */
export function blendWeight(value: number): Float64Array {
  return new Float64Array([value]);
}

/**
 * `v = lerp(v, x, w)` for every float whose `mask` entry is 1 (`mask` null: every float).
 * `w >= 1` copies `x` exactly (so a layer at full weight reproduces its value, angles included).
 */
export function lerpMasked(
  v: Float64Array,
  x: Readonly<Float64Array>,
  w: BlendWeight,
  mask: Readonly<Uint8Array> | null,
): void {
  const weight = w[0];
  if (!(weight > 0)) return;
  const full = weight >= 1;
  const size = v.length;
  for (let i = 0; i < size; i++) {
    if (mask !== null && mask[i] === 0) continue;
    if (full) {
      v[i] = x[i];
    } else if (FLOAT_KIND[i] === KIND_ANGLE) {
      v[i] += (((((x[i] - v[i] + 540) % 360) + 360) % 360) - 180) * weight;
    } else {
      v[i] += (x[i] - v[i]) * weight;
    }
  }
}

/**
 * `out = a + (b - a) * t` per float (shortest path for angles). `t` may leave 0..1 (overshooting
 * eases extrapolate); call {@link clampWeights} afterwards when weights must stay in 0..1.
 */
export function lerpVectors(
  out: Float64Array,
  a: Readonly<Float64Array>,
  b: Readonly<Float64Array>,
  t: BlendWeight,
): void {
  const weight = t[0];
  const size = out.length;
  for (let i = 0; i < size; i++) {
    if (FLOAT_KIND[i] === KIND_ANGLE) {
      out[i] = a[i] + (((((b[i] - a[i] + 540) % 360) + 360) % 360) - 180) * weight;
    } else {
      out[i] = a[i] + (b[i] - a[i]) * weight;
    }
  }
}

/** Clamps every weight float of `v` to 0..1 (after an overshooting transition lerp). */
export function clampWeights(v: Float64Array): void {
  const size = v.length;
  for (let i = 0; i < size; i++) {
    if (FLOAT_KIND[i] !== KIND_WEIGHT) continue;
    if (v[i] < 0) v[i] = 0;
    else if (v[i] > 1) v[i] = 1;
  }
}

/** Whether `vector` has the branch of float `i` active (always true off-branch). */
function hasBranch(vector: Readonly<Float64Array>, i: number): boolean {
  const branch = FLOAT_BRANCH[i];
  return branch === 0 || vector[BRANCH_TAG_OFFSET[branch - 1]] >= 0.5;
}

/**
 * `out` = weighted mean of `vectors` (weights are renormalized, so any positive weights work).
 * Angles: with two contributors, the shortest-path lerp from the first by the second's share
 * (exactly what a transition passing that weight gives); with three or more, the weighted circular
 * mean; both expressed next to the first contributor's angle (equal angles stay exactly equal). Branch-local floats average only the contributors whose branch is active,
 * renormalized among them; when none has it, the first vector's value (its branch defaults).
 */
export function weightedMean(
  out: Float64Array,
  vectors: readonly Readonly<Float64Array>[],
  weights: readonly number[],
): void {
  const size = out.length;
  const count = vectors.length;
  for (let i = 0; i < size; i++) {
    let total = 0;
    let first = -1;
    for (let k = 0; k < count; k++) {
      if (weights[k] > 0 && hasBranch(vectors[k], i)) {
        total += weights[k];
        if (first < 0) first = k;
      }
    }
    if (first < 0) {
      out[i] = vectors[0][i];
      continue;
    }
    const angle = FLOAT_KIND[i] === KIND_ANGLE;
    const reference = vectors[first][i];
    let sum = 0;
    let x = 0;
    let y = 0;
    let equal = true;
    let contributors = 0;
    let lastValue = reference;
    let lastWeight = 0;
    for (let k = first; k < count; k++) {
      if (!(weights[k] > 0) || !hasBranch(vectors[k], i)) continue;
      const value = vectors[k][i];
      if (value !== reference) equal = false;
      contributors++;
      lastValue = value;
      lastWeight = weights[k];
      if (angle) {
        x += Math.cos((value * Math.PI) / 180) * weights[k];
        y += Math.sin((value * Math.PI) / 180) * weights[k];
      } else {
        sum += value * weights[k];
      }
    }
    if (equal) {
      out[i] = reference;
    } else if (angle && contributors === 2) {
      const delta = ((((lastValue - reference + 540) % 360) + 360) % 360) - 180;
      out[i] = reference + delta * (lastWeight / total);
    } else if (angle) {
      const mean = (Math.atan2(y / total, x / total) * 180) / Math.PI;
      out[i] = reference + ((((mean - reference + 540) % 360) + 360) % 360) - 180;
    } else {
      out[i] = sum / total;
    }
  }
}
