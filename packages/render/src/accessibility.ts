/**
 * Render accessibility knobs (A11Y-03, A11Y-04, A11Y-08, A11Y-09; M18 contract §13.1, ADR 0121):
 * `renderer.accessibility`. The settings applier writes them from Local Settings; every knob is a
 * uniform or CPU-side value, so a change never rebuilds anything (I1, ADR 0035). Values are clamped
 * where they are read.
 *
 * @module
 */

/** `renderer.accessibility` (M18 §13.1). */
export interface RenderAccessibility {
  /** Multiplies DoF blur (tilt-shift and stage). 0..1. Default 1; reduce motion 0.5. */
  tiltShiftScale: number;
  /** Multiplies camera follow lag. 0.25..1. Default 1; reduce motion 0.5. */
  cameraLagScale: number;
  /** Multiplies hull outline width for gameplay roles. 1..3. Default 1; high contrast 2. */
  outlineScale: number;
  /** Lower bound for gameplay-role outline opacity. 0..1. Default 0; high contrast 1. */
  outlineOpacityFloor: number;
  /** Multiplies flash intensity (§13.7). 0..1. Default 1; reduce flashing 0.5. */
  flashIntensityScale: number;
  /** Multiplies bloom strength. 0..1. Default 1; reduce flashing 0.5. */
  bloomScale: number;
}

/** A new {@link RenderAccessibility} with every knob at its default. */
export function defaultRenderAccessibility(): RenderAccessibility {
  return {
    tiltShiftScale: 1,
    cameraLagScale: 1,
    outlineScale: 1,
    outlineOpacityFloor: 0,
    flashIntensityScale: 1,
    bloomScale: 1,
  };
}
