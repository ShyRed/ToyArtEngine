/**
 * Material Family section of a Style Preset (M01 contract §4, M03 §3.1, §3.2).
 *
 * @module
 */

/** One Material Family's shading values. */
export interface MaterialFamilyStyle {
  roughness: number;
  metalness: number;
  sheen?: { amount: number; roughness: number; lighten: number };
  clearcoat?: { amount: number; roughness: number };
  /** In the Style Vector, unused in M03 (gel water renders opaque until REN-17, M13). */
  transmission?: number;
  /** Overrides shading.wrap for this family. */
  wrap?: number;
  /**
   * Procedural micro detail; `recipe` must equal FAMILY_DETAIL_RECIPE[family] or "none" ("none" is
   * encoded as detail strength 0 and never changes the graph, M03 §6.1).
   */
  microDetail?: { recipe: string; scale: number; strength: number };
  /**
   * Emissive term (absent = none): ADDED to the lit color as baseColor x intensity x pulse and
   * written to the bloom (emissive) MRT channel (§6.3, §8.1). pulsePeriodS 0 or pulseAmount 0 = steady.
   */
  emissive?: { intensity: number; pulsePeriodS: number; pulseAmount: number };
  /** Toon/soft specular weight 0..1 (principles.md §5 "+ spec" families 1, vinyl 1, others 0). */
  specularWeight: number;
  /** Glaze pooling in creases and toward the bottom, 0..1 (ceramic 1, others 0; principles.md §5). */
  glazePooling: number;
  /**
   * The family's default Texture Bake (M21 §11.1, the pattern scale; microDetail stays the micro
   * scale). A mesh part's own bake overrides recipe, seed and params; strengths stay from style.
   */
  bake: MaterialBakeStyle;
  /** Edge-wear band from the mesh detail's wear channel, 0..1 (M21 §10); absent = 0. */
  wear?: number;
}

/**
 * The Bake Recipe ids (`BAKE_RECIPES` of `@toyart/procgen`, M21 §11.1), in the same order. Style
 * imports only core (layering), so the list is kept here as well;
 * `packages/render/src/bake_recipes_sync_test.ts` keeps the two equal.
 */
export const STYLE_BAKE_RECIPES = Object.freeze(
  [
    "stitching",
    "grain",
    "ripples",
    "layerLines",
    "glaze",
    "paintedStrokes",
    "speckle",
    "lumps",
  ] as const,
);

/** A Bake Recipe a Material Family may bake (`BakeRecipeId` of `@toyart/procgen`). */
export type StyleBakeRecipe = typeof STYLE_BAKE_RECIPES[number];

/** A Material Family's default Texture Bake. */
export interface MaterialBakeStyle {
  /** The Bake Recipe, or "none" (no bake: the neutral 1×1 texture). */
  recipe: StyleBakeRecipe | "none";
  /** Albedo modulation strength, 0–1; 0 = the bake does not change the colour. */
  strength: number;
  /** Normal perturbation strength, 0–1. */
  normalStrength: number;
  /** Metres per texture tile, 0.05–16. */
  tileM: number;
}
