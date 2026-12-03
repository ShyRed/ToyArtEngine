/**
 * Mesh LOD selection (REN-19, M13 contract §10.2): a drawable's level from the projected height of
 * its bounding sphere as a fraction of the viewport, with hysteresis, scaled by the Quality
 * Preset's `drawDistanceScale`. Pure and three-free.
 *
 * ```text
 * fraction = radius · projection[5] / distance      (perspective; orthographic: radius · projection[5])
 * level 0 → 1 below LOD_SCREEN_FRACTIONS[0] · (1 − h), back above LOD_SCREEN_FRACTIONS[0] · (1 + h)
 * level 1 → 2 below LOD_SCREEN_FRACTIONS[1] · (1 − h), back above LOD_SCREEN_FRACTIONS[1] · (1 + h)
 * ```
 *
 * `fraction` is multiplied by `drawDistanceScale` first, so a Preset that draws less far (0.6 on
 * `low`) also switches to coarser levels earlier.
 *
 * @module
 */

/** Screen-height fractions below which LOD1 and LOD2 are drawn (TUNED). */
export const LOD_SCREEN_FRACTIONS: readonly [number, number] = Object.freeze([0.25, 0.1]) as never;

/** Hysteresis around each fraction: ±10 % (TUNED). */
export const LOD_HYSTERESIS = 0.1;

/** The coarsest level. */
export const MAX_LOD_LEVEL = 2;

/**
 * The projected height of a bounding sphere as a fraction of the viewport height: `radius` and
 * `distance` in metres, `projectionY` = element 5 of the camera's projection matrix (column-major),
 * `orthographic` when the projection has no perspective divide.
 */
export function projectedScreenFraction(
  radius: number,
  distance: number,
  projectionY: number,
  orthographic = false,
): number {
  if (orthographic) return radius * projectionY;
  if (distance <= radius) return Number.POSITIVE_INFINITY; // the camera is inside the sphere
  return (radius * projectionY) / distance;
}

/**
 * The level (0..2) to draw, given the level drawn now and the projected fraction (already scaled
 * by `drawDistanceScale`). Moves at most as far as the fraction asks; each boundary has the
 * {@link LOD_HYSTERESIS} band, so a fraction that wobbles around a boundary keeps its level.
 */
export function selectLodLevel(current: number, fraction: number): number {
  let level = Math.min(MAX_LOD_LEVEL, Math.max(0, Math.floor(current)));
  while (level < MAX_LOD_LEVEL && fraction < LOD_SCREEN_FRACTIONS[level] * (1 - LOD_HYSTERESIS)) {
    level++;
  }
  while (level > 0 && fraction > LOD_SCREEN_FRACTIONS[level - 1] * (1 + LOD_HYSTERESIS)) {
    level--;
  }
  return level;
}
