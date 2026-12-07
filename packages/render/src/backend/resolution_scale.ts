/**
 * The resolution scale (M16 contract §17.4, UI-15): `renderer.resolutionScale` multiplies the
 * device pixel ratio after the Quality Preset's `pixelRatioCap`, so a Player can trade sharpness for
 * frame rate without changing the Quality Preset. A change resizes the drawing buffer only (the
 * renderer is never re-created). Pure math, eager-safe: the facade imports it without the backend.
 *
 * @module
 */

/** Lowest resolution scale. */
export const RESOLUTION_SCALE_MIN = 0.5;
/** Highest resolution scale (the default: the capped device pixel ratio as is). */
export const RESOLUTION_SCALE_MAX = 1;
/** Resolution scales are multiples of this step. */
export const RESOLUTION_SCALE_STEP = 0.05;

/**
 * `value` snapped to a multiple of {@link RESOLUTION_SCALE_STEP} and clamped to
 * [{@link RESOLUTION_SCALE_MIN}, {@link RESOLUTION_SCALE_MAX}]; not-a-number gives the maximum.
 */
export function clampResolutionScale(value: number): number {
  if (!Number.isFinite(value)) return RESOLUTION_SCALE_MAX;
  const snapped = Math.round(value / RESOLUTION_SCALE_STEP) * RESOLUTION_SCALE_STEP;
  const rounded = Math.round(snapped * 100) / 100;
  return Math.min(RESOLUTION_SCALE_MAX, Math.max(RESOLUTION_SCALE_MIN, rounded));
}

/** The device pixel ratio, capped by the Quality Preset. */
export function cappedPixelRatio(cap: number): number {
  const ratio = globalThis.devicePixelRatio;
  return Math.min(typeof ratio === "number" && ratio > 0 ? ratio : 1, cap);
}

/** The pixel ratio the drawing buffer uses: the capped device pixel ratio times `scale`. */
export function scaledPixelRatio(cap: number, scale: number): number {
  return cappedPixelRatio(cap) * scale;
}
