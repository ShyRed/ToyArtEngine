/**
 * Group Camera numbers (M20 contract §8.3, **TUNED**): one named constant, read by the pure framing
 * (`group_framing.ts`), the render rig smoothing (`backend/rigs/group_follow.ts`) and the engine's
 * keep-in-frame glue.
 *
 * @module
 */

/** Tuned defaults of the Group Camera. */
export const GROUP_CAMERA_DEFAULTS: {
  /** `groupCamera.maxDistance` 0 resolves to the rig's distance × zoom × this factor. */
  readonly maxDistanceScale: number;
  /** Smoothing rate (1/s, `damp` lambda) while the camera distance grows (pulling out). */
  readonly pullOutLambda: number;
  /** Smoothing rate (1/s) while the camera distance shrinks (pushing in); slower than pulling out. */
  readonly pushInLambda: number;
  /** Smoothing rate (1/s) of the framed centre. */
  readonly centreLambda: number;
  /** `push` acts this fraction of the half frame before the limit frame's edge. */
  readonly pushEdgeSlack: number;
} = Object.freeze({
  maxDistanceScale: 1.8,
  pullOutLambda: 4,
  pushInLambda: 1.5,
  centreLambda: 6,
  pushEdgeSlack: 0.05,
});

/**
 * Up to this many targets the anchor subset is found by trying every subset (2^n); beyond it, a
 * greedy pass drops the target that needs the most distance until the rest fit.
 */
export const GROUP_FRAMING_EXHAUSTIVE_TARGETS = 10;
