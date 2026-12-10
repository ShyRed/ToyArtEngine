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
 * `low`) also switches to coarser levels earlier. Since M18 the Quality Preset's `meshLodBias`
 * adds whole levels on top (`low`: one level coarser).
 *
 * @module
 */

/** Screen-height fractions below which LOD1 and LOD2 are drawn (TUNED). */
export const LOD_SCREEN_FRACTIONS: readonly [number, number] = /* @__PURE__ */ Object.freeze([
  0.25,
  0.1,
]) as never;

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
 *
 * Since M18 (AST-18, §11): `bias` (the Quality Preset's `meshLodBias`, `low` 1) levels are added
 * to the level the fraction asks for, clamped to {@link MAX_LOD_LEVEL}; a model without that level
 * draws its next finer one (`drawnLevelNode`). The hysteresis works on the unbiased level, so a
 * biased level stays as steady as an unbiased one.
 */
export function selectLodLevel(current: number, fraction: number, bias = 0): number {
  const shift = biasLevels(bias);
  let level = Math.min(MAX_LOD_LEVEL, Math.max(0, Math.floor(current) - shift));
  while (level < MAX_LOD_LEVEL && fraction < LOD_SCREEN_FRACTIONS[level] * (1 - LOD_HYSTERESIS)) {
    level++;
  }
  while (level > 0 && fraction > LOD_SCREEN_FRACTIONS[level - 1] * (1 + LOD_HYSTERESIS)) {
    level--;
  }
  return Math.min(MAX_LOD_LEVEL, level + shift);
}

/**
 * A generated mesh's `lod` (M13 §10.2: 0..2) with the Quality Preset's `meshLodBias` added and
 * clamped to {@link MAX_LOD_LEVEL} (M18 §11: generated meshes' `context.lod`).
 */
export function biasedMeshLod(lod: number, bias: number): 0 | 1 | 2 {
  const base = Math.min(MAX_LOD_LEVEL, Math.max(0, Math.floor(lod)));
  return Math.min(MAX_LOD_LEVEL, base + biasLevels(bias)) as 0 | 1 | 2;
}

/** A `meshLodBias` as whole levels in 0..MAX_LOD_LEVEL (fractions, negatives and NaN clamp). */
function biasLevels(bias: number): number {
  return bias >= 1 ? Math.min(MAX_LOD_LEVEL, Math.floor(bias)) : 0;
}
