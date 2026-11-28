/**
 * The stepped snapshot rule (ANI-08 stop-motion, M04 §12.6): pure. For an Entity whose
 * `animatorPose.stepFps > 0`, render shows the current snapshot of its pose rows and of `feelPose`
 * without alpha interpolation (both change only on step Ticks). Its `transform` keeps interpolating
 * by alpha, so camera follow never judders, unless `animatorPose.holdTransform` is true: then
 * `render.snapshot` refreshes the transform only on step Ticks (when `steppedAtTick` changes) and
 * render shows it without interpolation too.
 *
 * @module
 */

/** The interpolation factor of pose rows and `feelPose`: 1 while stepped, else the Frame alpha. */
export function steppedAlpha(stepFps: number, alpha: number): number {
  return stepFps > 0 ? 1 : alpha;
}

/** True when the drawn transform is held between steps (stepped and `holdTransform`). */
export function holdsTransform(stepFps: number, holdTransform: boolean): boolean {
  return stepFps > 0 && holdTransform;
}

/** The interpolation factor of the transform: 1 while held, else the Frame alpha. */
export function transformAlpha(stepFps: number, holdTransform: boolean, alpha: number): number {
  return holdsTransform(stepFps, holdTransform) ? 1 : alpha;
}

/**
 * Whether `render.snapshot` writes the live transform this Tick: always, unless the transform is
 * held and `steppedAtTick` equals the step Tick the snapshot already shows.
 */
export function refreshesTransform(
  stepFps: number,
  holdTransform: boolean,
  steppedAtTick: number,
  shownStepTick: number,
): boolean {
  return !holdsTransform(stepFps, holdTransform) || steppedAtTick !== shownStepTick;
}
