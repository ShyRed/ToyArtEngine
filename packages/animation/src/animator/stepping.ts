/**
 * Stop-motion stepping (ANI-08, M04 §13.3 step 8, §13.7): which rate an animated Entity steps at
 * and on which Ticks its drawn pose changes. Pure integer math on Tick numbers, so stepping never
 * depends on Frame timing and never touches simulation (both stepped Components are visual).
 *
 * @module
 */

/** Slowest stepped rate: 1–3 fps would read as broken, not as stop-motion. */
const MIN_STEP_FPS = 4;
/** Fastest stepped rate (the `steppingFps` field maximum). */
const MAX_STEP_FPS = 30;

/**
 * The resolved rate: `animator.steppingFps`, else the Style Preset's `animation.steppingFps`
 * rounded; 0 = smooth; 1–3 become 4, above 30 become 30.
 */
export function resolveStepFps(animatorFps: number, styleFps: number): number {
  const fps = animatorFps > 0 ? Math.round(animatorFps) : Math.round(styleFps);
  if (!(fps > 0)) return 0;
  return fps < MIN_STEP_FPS ? MIN_STEP_FPS : fps > MAX_STEP_FPS ? MAX_STEP_FPS : fps;
}

/**
 * True on the Ticks where `⌊tick · fixedDelta · fps⌋` changes (with fixedDelta = 1 / tickRate),
 * Tick 0 included. Computed as integers over `tickRate`, so no rounding error moves a step.
 */
export function isStepTick(tick: number, fps: number, tickRate: number): boolean {
  if (fps <= 0) return true;
  return Math.floor((tick * fps) / tickRate) !== Math.floor(((tick - 1) * fps) / tickRate);
}
