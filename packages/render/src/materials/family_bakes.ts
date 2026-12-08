/**
 * Each Material Family's default Texture Bake in the current style (M21 §11.1). The recipe is a
 * discrete style field (a blend never mixes two recipes), so it is read from `style.preset` only
 * when the style changes (`style.version`), never per Frame (§16.6).
 *
 * A family whose bake `strength` and `normalStrength` are both 0 is **silent**: any bake it
 * sampled would change no pixel, so nothing is baked for it (not its default bake, not a part's
 * own bake) and its materials keep the neutral 1×1 texture.
 *
 * @module
 */

import {
  MATERIAL_FAMILIES,
  type MaterialFamilyId,
  type StyleBakeRecipe,
  type StyleState,
} from "@toyart/style";

/** One family's bake settings that decide what is baked for it. */
export interface FamilyBake {
  /** The default bake recipe, "none" for no default bake. */
  readonly recipe: StyleBakeRecipe | "none";
  /** True when both bake strengths are 0: no bake would be visible, so none is baked. */
  readonly silent: boolean;
}

/** The bake settings of every Material Family. */
export type FamilyBakeRecipes = Readonly<Record<MaterialFamilyId, FamilyBake>>;

/** The bake settings of every family in `style` (a preset without bakes gives "none", silent). */
export function familyBakeRecipes(style: StyleState): FamilyBakeRecipes {
  const materials = style.preset.materials;
  const bakes = {} as Record<MaterialFamilyId, FamilyBake>;
  for (const family of MATERIAL_FAMILIES) {
    const bake = materials?.[family]?.bake;
    bakes[family] = Object.freeze({
      recipe: bake?.recipe ?? "none",
      silent: (bake?.strength ?? 0) === 0 && (bake?.normalStrength ?? 0) === 0,
    });
  }
  return Object.freeze(bakes);
}
