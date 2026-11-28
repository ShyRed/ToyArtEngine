/**
 * Weighted pose blending into scratch buffers (ANI-05, M04 §12.6 step 3): pure, allocation-free
 * helpers over flat typed arrays (3 floats per translation and scale, 4 per quaternion, 1 per morph
 * channel).
 *
 * - **Override layers** accumulate their rows' samples by weight (quaternions sign-aligned to a
 *   reference, then normalized), and the layer result replaces the pose below by the layer's total
 *   weight (capped at 1), on the bones of its mask.
 * - **Additive layers** add each row's delta to its clip's time-0 pose (translation difference,
 *   scale ratio, rotation `q0⁻¹ · q`) scaled by the row weight.
 *
 * Doubles (weights, blend factors) come in a {@link SampleArgs} holder, never as arguments: V8 boxes
 * a double argument of a call it does not inline (D14).
 *
 * @module
 */

import type { SampleArgs } from "./sample_args.ts";

/** Pose buffers for `bones` bones and `channels` morph channels. */
export class PoseBuffers {
  /** Translation, 3 per bone. */
  readonly t: Float32Array;
  /** Rotation quaternion (x, y, z, w), 4 per bone. */
  readonly r: Float32Array;
  /** Scale, 3 per bone. */
  readonly s: Float32Array;
  /** Morph weights, 1 per channel. */
  readonly m: Float32Array;

  constructor(bones: number, channels: number) {
    this.t = new Float32Array(bones * 3);
    this.r = new Float32Array(bones * 4);
    this.s = new Float32Array(bones * 3);
    this.m = new Float32Array(channels);
  }

  /** Copies every value of `from`. */
  copyFrom(from: PoseBuffers): void {
    this.t.set(from.t);
    this.r.set(from.r);
    this.s.set(from.s);
    this.m.set(from.m);
  }

  /** Sets every value to 0. */
  clear(): void {
    this.t.fill(0);
    this.r.fill(0);
    this.s.fill(0);
    this.m.fill(0);
  }
}

/** `acc[o..o+size) += w · src[so..so+size)` with `w = args.weight`. */
export function accumulate(
  acc: Float32Array,
  o: number,
  src: Float32Array,
  so: number,
  args: SampleArgs,
  size: number,
): void {
  const w = args.weight;
  for (let k = 0; k < size; k++) acc[o + k] += src[so + k] * w;
}

/** Adds `w · q` (`w = args.weight`) to the quaternion sum at `o`, flipped into the hemisphere of `reference[ro]`. */
export function accumulateQuat(
  acc: Float32Array,
  o: number,
  q: Float32Array,
  qo: number,
  args: SampleArgs,
  reference: Float32Array,
  ro: number,
): void {
  const w = args.weight;
  const dot = q[qo] * reference[ro] + q[qo + 1] * reference[ro + 1] +
    q[qo + 2] * reference[ro + 2] + q[qo + 3] * reference[ro + 3];
  const signed = dot < 0 ? -w : w;
  for (let k = 0; k < 4; k++) acc[o + k] += q[qo + k] * signed;
}

/** Normalizes the quaternion at `o`; a zero sum takes `fallback[fo]`. */
export function normalizeQuat(
  q: Float32Array,
  o: number,
  fallback: Float32Array,
  fo: number,
): void {
  // Not Math.hypot: its arguments are boxed (a 16-byte HeapNumber each) on every call.
  const length = Math.sqrt(
    q[o] * q[o] + q[o + 1] * q[o + 1] + q[o + 2] * q[o + 2] + q[o + 3] * q[o + 3],
  );
  if (length < 1e-12) {
    for (let k = 0; k < 4; k++) q[o + k] = fallback[fo + k];
    return;
  }
  for (let k = 0; k < 4; k++) q[o + k] /= length;
}

/** `pose[o..] = pose + (layer − pose) · k` with `k = args.blend` (vectors and morph weights). */
export function lerpInto(
  pose: Float32Array,
  o: number,
  layer: Float32Array,
  lo: number,
  args: SampleArgs,
  size: number,
): void {
  const k = args.blend;
  for (let i = 0; i < size; i++) pose[o + i] += (layer[lo + i] - pose[o + i]) * k;
}

/** `pose[o..] = nlerp(pose, layer, k)` with `k = args.blend`, along the shortest path. */
export function nlerpInto(
  pose: Float32Array,
  o: number,
  layer: Float32Array,
  lo: number,
  args: SampleArgs,
): void {
  const k = args.blend;
  const dot = pose[o] * layer[lo] + pose[o + 1] * layer[lo + 1] + pose[o + 2] * layer[lo + 2] +
    pose[o + 3] * layer[lo + 3];
  const sign = dot < 0 ? -1 : 1;
  for (let i = 0; i < 4; i++) pose[o + i] += (layer[lo + i] * sign - pose[o + i]) * k;
  normalizeQuat(pose, o, layer, lo);
}

/** Additive translation: `pose += w · (sample − first)` with `w = args.weight`. */
export function addTranslation(
  pose: Float32Array,
  o: number,
  sample: Float32Array,
  first: Float32Array,
  args: SampleArgs,
): void {
  const w = args.weight;
  for (let k = 0; k < 3; k++) pose[o + k] += (sample[k] - first[k]) * w;
}

/** Additive scale: `pose ⊙= 1 + w · (sample / first − 1)`, `w = args.weight` (a zero reference adds nothing). */
export function addScale(
  pose: Float32Array,
  o: number,
  sample: Float32Array,
  first: Float32Array,
  args: SampleArgs,
): void {
  const w = args.weight;
  for (let k = 0; k < 3; k++) {
    const reference = first[k];
    if (reference !== 0) pose[o + k] *= 1 + (sample[k] / reference - 1) * w;
  }
}

/**
 * Additive rotation: `pose = pose · nlerp(identity, first⁻¹ · sample, w)` with `w = args.weight`
 * (all unit quaternions, x, y, z, w order).
 */
export function addRotation(
  pose: Float32Array,
  o: number,
  sample: Float32Array,
  first: Float32Array,
  args: SampleArgs,
): void {
  const w = args.weight;
  // delta = conjugate(first) · sample
  const ax = -first[0], ay = -first[1], az = -first[2], aw = first[3];
  const bx = sample[0], by = sample[1], bz = sample[2], bw = sample[3];
  let dx = aw * bx + ax * bw + ay * bz - az * by;
  let dy = aw * by - ax * bz + ay * bw + az * bx;
  let dz = aw * bz + ax * by - ay * bx + az * bw;
  let dw = aw * bw - ax * bx - ay * by - az * bz;
  if (dw < 0) {
    dx = -dx;
    dy = -dy;
    dz = -dz;
    dw = -dw;
  }
  // nlerp(identity, delta, w)
  dx *= w;
  dy *= w;
  dz *= w;
  dw = 1 + (dw - 1) * w;
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz + dw * dw); // not Math.hypot (boxes)
  if (length < 1e-12) return;
  dx /= length;
  dy /= length;
  dz /= length;
  dw /= length;
  // pose = pose · delta
  const px = pose[o], py = pose[o + 1], pz = pose[o + 2], pw = pose[o + 3];
  pose[o] = pw * dx + px * dw + py * dz - pz * dy;
  pose[o + 1] = pw * dy - px * dz + py * dw + pz * dx;
  pose[o + 2] = pw * dz + px * dy - py * dx + pz * dw;
  pose[o + 3] = pw * dw - px * dx - py * dy - pz * dz;
}
