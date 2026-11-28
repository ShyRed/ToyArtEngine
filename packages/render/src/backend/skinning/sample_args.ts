/**
 * Doubles handed to the per-track skinning helpers through a holder object instead of call
 * arguments (D14, M04 §17.6). V8 boxes a double argument into a new 16-byte HeapNumber whenever it
 * does not inline the callee; together with `Math.hypot` (whose arguments are boxed too, so the
 * helpers use `Math.sqrt`) that made pose sampling allocate about 1.6 KB per skinned Entity per
 * Frame. A double stored in an existing double field is written in place, and integers and typed
 * arrays pass free, so the helpers read their doubles from here (the animator's `BlendInput` and
 * `LayerStep` holders do the same).
 *
 * @module
 */

/** The doubles of one sampler record's current row and layer. */
export class SampleArgs {
  // Fractional initial values give the fields a double representation from the start.
  /** Seconds into the clip of the row being sampled (`sampleTrack`). */
  time = 0.5;
  /** Weight of the row being accumulated or added (`accumulate*`, `add*`). */
  weight = 0.5;
  /** Blend factor of an override layer over the pose below, 0..1 (`lerpInto`, `nlerpInto`). */
  blend = 0.5;
}

/** The Frame alpha handed to `PoseSnapshot.interpolate` (1 for stepped Entities). */
export class FrameAlpha {
  /** 0..1: how far the Frame is between the previous and the current Tick. */
  alpha = 0.5;
}
