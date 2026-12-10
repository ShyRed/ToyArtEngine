/**
 * The uniform values of one Texture Bake (M21 §11.2), pure: the two recipe params in
 * `BAKE_RECIPE_INFO` order (defaults filled in), the seed folded into a float the GPU hash keeps
 * exact, and the pattern cells per tile.
 *
 * Cells per tile: recipes with a feature size in metres (`cellM`, `waveM`, `bandM`, `strokeM`,
 * `sizeM`) get `round(tileM / size)`; the others a fixed density per metre
 * ({@link CELLS_PER_M}). Always an integer ≥ 1, so every pattern tiles.
 *
 * @module
 */

import { BAKE_RECIPE_INFO, type BakeRecipeId, type TextureBakeSpec } from "@toyart/procgen";

/** Cells per metre of the recipes without a size param. */
export const CELLS_PER_M: Readonly<Partial<Record<BakeRecipeId, number>>> = /* @__PURE__ */ Object
  .freeze({
    grain: 6,
    glaze: 8,
    speckle: 48,
  });

/** Most cells per tile (a 16 m tile of 1 cm cells would be noise). */
const MAX_CELLS = 256;
/** Seeds fold into this range: the GPU hash converts the float to an integer exactly below 2²⁴. */
const SEED_RANGE = 65521;

/** The uniform values of one bake. */
export interface BakeUniformValues {
  readonly a: number;
  readonly b: number;
  readonly seed: number;
  readonly features: number;
  /** Metres per tile the pixels were baked for. */
  readonly tileM: number;
}

/** The uniform values of `spec` (validated beforehand). */
export function bakeUniformValues(spec: TextureBakeSpec): BakeUniformValues {
  const info = BAKE_RECIPE_INFO[spec.recipe];
  const names = Object.keys(info.params);
  const value = (name: string) => spec.params?.[name] ?? info.params[name].default;
  const tileM = spec.tileM ?? info.tileM;
  const perMetre = CELLS_PER_M[spec.recipe];
  const size = perMetre === undefined ? value(names[0]) : 1 / perMetre;
  const features = Math.min(MAX_CELLS, Math.max(1, Math.round(tileM / size)));
  return {
    a: value(names[0]),
    b: value(names[1]),
    seed: (spec.seed >>> 0) % SEED_RANGE,
    features,
    tileM,
  };
}
