/**
 * The Bake Recipes (M21 contract §11.1, PROC-33): the eight pattern-scale textures a Material
 * Family or a mesh part may bake, their pixel versions and their params. Pure data: the GPU graphs
 * live in `packages/render/src/backend/bakes/`.
 *
 * @module
 */

/** A Bake Recipe id. */
export type BakeRecipeId =
  /** Quilted fabric: diamond or square seams with puffed cells (fabric, felt). */
  | "stitching"
  /** Wood grain rings and pores (wood). */
  | "grain"
  /** Long soft wind ripples (sand). */
  | "ripples"
  /** Sandstone strata with soft breaks (clay, rocks). */
  | "layerLines"
  /** Ceramic glaze pooling and fine crazing (ceramic). */
  | "glaze"
  /** Painted grass and leaf strokes (felt lawn, foliage). */
  | "paintedStrokes"
  /** Vinyl and plastic speckle with soft dents (vinyl, glossyPlastic, paintedMetal). */
  | "speckle"
  /** Rounded stone lumps with cavities (clay walls, stepping stones). */
  | "lumps";

/** Every Bake Recipe id, in documentation order. */
export const BAKE_RECIPES: readonly BakeRecipeId[] = Object.freeze([
  "stitching",
  "grain",
  "ripples",
  "layerLines",
  "glaze",
  "paintedStrokes",
  "speckle",
  "lumps",
]);

/** Bumped when a recipe's pixels change; part of every cache key. All 1 in M21. */
export const BAKE_RECIPE_VERSIONS: Readonly<Record<BakeRecipeId, number>> = Object.freeze({
  stitching: 1,
  grain: 1,
  ripples: 1,
  layerLines: 1,
  glaze: 1,
  paintedStrokes: 1,
  speckle: 1,
  lumps: 1,
});

/** One recipe param: its range and default. */
export interface BakeParamRange {
  readonly min: number;
  readonly max: number;
  readonly default: number;
}

/** Each recipe's params (keys and ranges), and its default metres per tile. */
export interface BakeRecipeInfo {
  readonly params: Readonly<Record<string, BakeParamRange>>;
  readonly tileM: number;
}

function range(min: number, max: number, defaultValue: number): BakeParamRange {
  return Object.freeze({ min, max, default: defaultValue });
}

/**
 * The params of every recipe (TUNED by the bake recipes; a key outside this table fails with
 * TAE7963). `cellM`, `waveM`, `bandM`, `strokeM` and `sizeM` are feature sizes in metres; the
 * others are 0–1 amounts.
 */
export const BAKE_RECIPE_INFO: Readonly<Record<BakeRecipeId, BakeRecipeInfo>> = Object.freeze({
  stitching: { params: { cellM: range(0.02, 1, 0.12), puff: range(0, 1, 0.5) }, tileM: 1 },
  grain: { params: { rings: range(0, 1, 0.5), pores: range(0, 1, 0.3) }, tileM: 1 },
  ripples: { params: { waveM: range(0.05, 4, 0.6), sharpness: range(0, 1, 0.4) }, tileM: 4 },
  layerLines: { params: { bandM: range(0.01, 2, 0.15), breaks: range(0, 1, 0.3) }, tileM: 2 },
  glaze: { params: { pooling: range(0, 1, 0.6), crazing: range(0, 1, 0.2) }, tileM: 1 },
  paintedStrokes: {
    params: { strokeM: range(0.01, 1, 0.08), density: range(0, 1, 0.6) },
    tileM: 2,
  },
  speckle: { params: { density: range(0, 1, 0.3), dents: range(0, 1, 0.2) }, tileM: 1 },
  lumps: { params: { sizeM: range(0.05, 2, 0.3), cavities: range(0, 1, 0.4) }, tileM: 2 },
});
