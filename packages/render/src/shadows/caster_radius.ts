/**
 * Far shadow cascade caster sizes (PERF-16; M23 contract §5.2, ADR 0143): the world radius of a
 * caster and the smallest radius the far cascade still draws. Pure helpers of the far cascade
 * filter; casters under the limit keep their shadow in the near cascade.
 *
 * @module
 */

/**
 * The world bounding radius of a caster in metres: the geometry's bounding-sphere radius × its
 * largest world scale × the largest instance scale of an instanced mesh (from
 * `userData.toyartMaxInstanceScale`, 1 for a plain mesh). Pure.
 *
 * @example
 * ```ts
 * casterRadiusM(0.5, 2, 1.5); // 1.5
 * ```
 */
export function casterRadiusM(
  geometryRadius: number,
  maxWorldScale: number,
  maxInstanceScale: number,
): number {
  return geometryRadius * Math.abs(maxWorldScale) * Math.abs(maxInstanceScale);
}

/**
 * The smallest caster radius the far cascade draws, in metres:
 * `texels × cascadeWidthM / mapSize / 2` (`texels` is the minimum caster **diameter** in
 * far-cascade texels, `QualitySettings.shadowFarCasterTexels`). Returns 0, so nothing is
 * filtered, when `texels` or `mapSize` is not positive. Pure.
 *
 * @example
 * ```ts
 * farCasterMinRadiusM(8, 128, 2048); // 0.25
 * ```
 */
export function farCasterMinRadiusM(
  texels: number,
  cascadeWidthM: number,
  mapSize: number,
): number {
  if (!(texels > 0) || !(mapSize > 0) || !(cascadeWidthM > 0)) return 0;
  return (texels * cascadeWidthM) / mapSize / 2;
}
