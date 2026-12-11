/**
 * The cosmetic seed of a Critical placement's visual Recipe (M23 §4.6): the derived seed of
 * the placement, mapped onto one of the Recipe's Impostor Variants when it is an Impostor
 * Recipe, so a forest of one Recipe shares a few Impostor species instead of one per tree.
 * Cosmetic only (M23 I5): the Gameplay Object proxy, its collider and the Critical Data are
 * untouched. Internal module.
 *
 * @module
 */

import { type RecipeLibrary, variantSeed } from "@toyart/procgen";
import { IMPOSTOR_VARIANTS_DEFAULT, impostorVariantSeed } from "@toyart/render";

/** Variants of the per-object seed a Critical placement derives from (`variantSeed`). */
const OBJECT_VARIANTS = 4;

/**
 * The `recipe` seed of a Critical placement of `recipe` (registered in `recipes`): the derived
 * seed `variantSeed(dressingSeed, recipe, objectVariant mod 4)`, then for an Impostor Recipe
 * `impostorVariantSeed(recipe, derived, impostorVariants ?? IMPOSTOR_VARIANTS_DEFAULT)`.
 */
export function criticalPlacementSeed(
  recipes: RecipeLibrary,
  recipe: string,
  dressingSeed: number,
  objectVariant: number,
): number {
  const derived = variantSeed(dressingSeed, recipe, objectVariant % OBJECT_VARIANTS);
  const document = recipes.get(recipe);
  if (document.impostor !== true) return derived;
  return impostorVariantSeed(
    recipe,
    derived,
    document.impostorVariants ?? IMPOSTOR_VARIANTS_DEFAULT,
  );
}
