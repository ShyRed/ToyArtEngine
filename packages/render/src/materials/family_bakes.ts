/**
 * Each Material Family's default Texture Bake recipe in the current style (M21 §11.1). The recipe
 * is a discrete style field (a blend never mixes two recipes), so it is read from `style.preset`
 * only when the style changes (`style.version`), never per Frame (§16.6).
 *
 * @module
 */

import {
  MATERIAL_FAMILIES,
  type MaterialFamilyId,
  type StyleBakeRecipe,
  type StyleState,
} from "@toyart/style";

/** A family's default bake recipe, "none" for no bake. */
export type FamilyBakeRecipes = Readonly<Record<MaterialFamilyId, StyleBakeRecipe | "none">>;

/** The default bake recipe of every family in `style` (a preset without bakes gives "none"). */
export function familyBakeRecipes(style: StyleState): FamilyBakeRecipes {
  const materials = style.preset.materials;
  const recipes = {} as Record<MaterialFamilyId, StyleBakeRecipe | "none">;
  for (const family of MATERIAL_FAMILIES) {
    recipes[family] = materials?.[family]?.bake?.recipe ?? "none";
  }
  return Object.freeze(recipes);
}
