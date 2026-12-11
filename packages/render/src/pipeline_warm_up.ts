/**
 * Pipeline Warm-up (REN-41; M21 contract §9.1): the three-free constant of the Level warm-up the
 * backend runs behind the loading Screen, and (since M23 §8.3) the split of its time.
 *
 * @module
 */

/** Hidden Frames the Level warm-up renders into a 64 × 64 target with culling off (§9.1 step 5). */
export const WARM_UP_FRAMES = 3;

/**
 * Where a Level warm-up's time went (M23 contract §8.3), each part of the load report's
 * `warmUpMs`; `Renderer.prewarm()` resolves to it after a Level warm-up of a browser backend.
 */
export interface LevelWarmUpTimings {
  /** Step 4: `scenePass.compileAsync`, ms. */
  readonly compileMs: number;
  /** Step 5: the hidden warm-up Frames, ms (0 when a Quality switch skipped them). */
  readonly hiddenFramesMs: number;
  /** The presented Frame and the GPU idle wait after it, ms. */
  readonly presentMs: number;
}
