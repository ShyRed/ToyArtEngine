/**
 * Pacing of the Texture Bakes that run after the first playable Frame (M21 §11.2, PERF-03): a
 * cache miss bakes in play, at most one bake per drawn Frame, and a bake whose GPU submit took
 * longer than {@link BAKE_FRAME_BUDGET_MS} rests the following Frames so that, on average, the
 * bakes spend no more than that budget per Frame. Pure, so the rule is tested without a GPU.
 *
 * @module
 */

/** GPU submit time the deferred bakes may spend per drawn Frame on average, ms. */
export const BAKE_FRAME_BUDGET_MS = 3;

/**
 * The Frames to skip after a bake whose draw and submit took `submitMs`: 0 within the budget,
 * else enough Frames that the bake's cost spreads to {@link BAKE_FRAME_BUDGET_MS} per Frame.
 */
export function bakeRestFrames(submitMs: number): number {
  if (!(submitMs > BAKE_FRAME_BUDGET_MS)) return 0;
  return Math.ceil(submitMs / BAKE_FRAME_BUDGET_MS) - 1;
}
