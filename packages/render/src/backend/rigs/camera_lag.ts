/**
 * Camera follow lag under `renderer.accessibility.cameraLagScale` (A11Y-04; M18 contract §13.1):
 * a lag scale `s` scales a follow spring's response time by `s` — stiffness ÷ s², damping ÷ s, so
 * the damping ratio (the spring's character) stays and only the lag shrinks. The Group Camera's
 * catch-up rates are divided by `s` the same way (`group_follow.ts`).
 *
 * Every rig reads the scale from its {@link RigFrame} (`lagScale`, written by the dispatcher each
 * Frame), so nothing here takes a fractional call argument (PERF-05). Allocation-free.
 *
 * @module
 */

import type { SpringParams } from "@toyart/core";
import type { RigFrame } from "./rig_types.ts";

/** Lowest camera lag scale (`RenderAccessibility.cameraLagScale` 0.25..1). */
export const CAMERA_LAG_SCALE_MIN = 0.25;
/** Highest camera lag scale (the default: the style's own follow lag). */
export const CAMERA_LAG_SCALE_MAX = 1;

/** `value` clamped to [{@link CAMERA_LAG_SCALE_MIN}, {@link CAMERA_LAG_SCALE_MAX}]; NaN gives 1. */
export function clampCameraLagScale(value: number): number {
  if (!(value === value)) return CAMERA_LAG_SCALE_MAX;
  return value < CAMERA_LAG_SCALE_MIN
    ? CAMERA_LAG_SCALE_MIN
    : value > CAMERA_LAG_SCALE_MAX
    ? CAMERA_LAG_SCALE_MAX
    : value;
}

/** The frame's lag scale (absent: 1, the style's own lag). */
export function lagScaleOf(frame: Readonly<Pick<RigFrame, "lagScale">>): number {
  const scale = frame.lagScale;
  return scale === undefined ? CAMERA_LAG_SCALE_MAX : scale;
}

/**
 * Writes `params` with its response time scaled by the frame's lag scale into `out` and returns
 * `out`: stiffness ÷ s², damping ÷ s, mass unchanged.
 */
export function scaleSpringLag(
  out: SpringParams,
  params: Readonly<SpringParams>,
  frame: Readonly<Pick<RigFrame, "lagScale">>,
): SpringParams {
  const scale = lagScaleOf(frame);
  out.stiffness = params.stiffness / (scale * scale);
  out.damping = params.damping / scale;
  out.mass = params.mass;
  return out;
}
