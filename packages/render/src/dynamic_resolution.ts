/**
 * Dynamic Resolution (REN-24; M18 contract §8.1, ADR 0119): `renderer.dynamicResolution`. The
 * renderer holds its frame budget first by scaling the render resolution between
 * {@link DYNAMIC_RESOLUTION_MIN} and the Player's `resolutionScale` on a
 * {@link DYNAMIC_RESOLUTION_STEP} grid, and only then by a Quality step. It never changes style
 * (I1).
 *
 * @module
 */

/** `renderer.dynamicResolution`. */
export interface DynamicResolution {
  /** Settings `graphics.dynamicResolution`. Default true. */
  enabled: boolean;
  /** The controller's current factor on the 0.1 grid, DYNAMIC_RESOLUTION_MIN..ceiling. */
  readonly scale: number;
  /** renderer.resolutionScale: the controller never goes above the Player's choice. */
  readonly ceiling: number;
}

/** Lowest dynamic resolution scale. */
export const DYNAMIC_RESOLUTION_MIN = 0.5;
/** Dynamic resolution scales are multiples of this step. */
export const DYNAMIC_RESOLUTION_STEP = 0.1;
