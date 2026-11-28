/**
 * Material Families and their detail recipes (STY-08, PROC-12; M03 contract §3.2).
 *
 * @module
 */

/** Names of the shared Material Families (principles.md §5). Two are appended in M03. */
export type MaterialFamilyId =
  | "vinyl"
  | "glossyPlastic"
  | "clay"
  | "felt"
  | "wood"
  | "ceramic"
  | "fabric"
  | "paper"
  | "gelWater"
  | "collectible"
  | "emissive"
  | "paintedMetal"
  | "glassMarble";

/** Documentation order; the two M03 families are appended so existing mesh.family data stays valid. */
export const MATERIAL_FAMILIES: readonly [MaterialFamilyId, ...MaterialFamilyId[]] = [
  "vinyl",
  "glossyPlastic",
  "clay",
  "felt",
  "wood",
  "ceramic",
  "fabric",
  "paper",
  "gelWater",
  "collectible",
  "emissive",
  "paintedMetal",
  "glassMarble",
];

/** The fixed set of procedural detail graphs (PROC-12). One GPU program shape per recipe and Quality class. */
export type DetailRecipeId =
  | "none"
  | "speckle"
  | "bumps"
  | "fuzz"
  | "grain"
  | "weave"
  | "fiber"
  | "glints"
  | "brush";

/** Every detail recipe id, `"none"` first. */
export const DETAIL_RECIPES: readonly DetailRecipeId[] = [
  "none",
  "speckle",
  "bumps",
  "fuzz",
  "grain",
  "weave",
  "fiber",
  "glints",
  "brush",
];

/** Each family's detail recipe; style tunes scale and strength only (ADR 0034). */
export const FAMILY_DETAIL_RECIPE: Readonly<Record<MaterialFamilyId, DetailRecipeId>> = Object
  .freeze({
    vinyl: "speckle",
    glossyPlastic: "speckle",
    clay: "bumps",
    felt: "fuzz",
    wood: "grain",
    ceramic: "speckle",
    fabric: "weave",
    paper: "fiber",
    gelWater: "none",
    collectible: "glints",
    emissive: "none",
    paintedMetal: "brush",
    glassMarble: "glints",
  });
