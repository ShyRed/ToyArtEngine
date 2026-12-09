/**
 * Binds Texture Bakes to toy materials (M21 §11.1, §11.2): the {@link ToyMaterialBakeHooks} of the
 * toy material cache. A used entry samples its part's own bake (`MeshData.bake`) or, without one,
 * its Material Family's default bake from style (`materials[family].bake.recipe`, seeded with the
 * family's detail seed; `materials/family_bakes.ts`); an unused entry, a family bake of `"none"`,
 * a silent family (both bake strengths 0: nothing is baked, not even a part's own bake) and a bake
 * still in flight sample the neutral 1×1 texture. Only the `bakeMap` texture binding changes, never a graph.
 *
 * The family recipe and its silence are read from the Style Preset (discrete, like the recipe):
 * {@link MaterialBakes.applyStyle} re-binds the used entries whose bake a Style switch changes.
 *
 * @module
 */

import type { TextureBakeSpec } from "@toyart/procgen";
import type { MaterialFamilyId } from "@toyart/style";
import type { FamilyBakeRecipes } from "../../materials/family_bakes.ts";
import { familyDetailSeed } from "../../materials/family_params.ts";
import {
  bakeUsersOf,
  type ToyMaterialBakeHooks,
  type ToyMaterialEntry,
} from "../materials/toy_materials.ts";
import type { Texture, ThreeModule } from "../three_types.ts";
import type { BakeLease, BakeRunner } from "./bake_runner.ts";
import { bakeSpecKey } from "./bake_spec_key.ts";
import { neutralBakeTexture } from "./bake_textures.ts";

/** The family's default bake, or null for `"none"`, a silent family or before the style is known. */
export function familyDefaultBake(
  recipes: FamilyBakeRecipes | null,
  family: MaterialFamilyId,
): TextureBakeSpec | null {
  const bake = recipes?.[family];
  if (bake === undefined || bake.recipe === "none" || bake.silent) return null;
  return { recipe: bake.recipe, seed: familyDetailSeed(family) };
}

/**
 * The bake an entry samples: its part's own bake, else its family's default; null (the neutral
 * texture) when its family is silent (both bake strengths 0), since no bake would be visible.
 */
export function entryBake(
  recipes: FamilyBakeRecipes | null,
  family: MaterialFamilyId,
  own: TextureBakeSpec | null,
): TextureBakeSpec | null {
  if (recipes?.[family]?.silent === true) return null;
  return own ?? familyDefaultBake(recipes, family);
}

interface Binding {
  /** The bake key bound now ("" = neutral). */
  key: string;
  lease: BakeLease | null;
}

/** The bake hooks of one toy material cache (see the module doc). */
export class MaterialBakes implements ToyMaterialBakeHooks {
  readonly #runner: BakeRunner;
  readonly #neutral: Texture;
  readonly #bindings = new Map<ToyMaterialEntry, Binding>();
  #recipes: FamilyBakeRecipes | null = null;

  constructor(three: ThreeModule, runner: BakeRunner) {
    this.#runner = runner;
    this.#neutral = neutralBakeTexture(three);
  }

  /** The style's family bakes; re-binds used entries whose bake changed (recipe or silence). */
  applyStyle(recipes: FamilyBakeRecipes): void {
    if (recipes === this.#recipes) return;
    this.#recipes = recipes;
    for (const [entry, binding] of this.#bindings) {
      if (bakeUsersOf(entry) > 0) this.#bind(entry, binding);
    }
  }

  attach(entry: ToyMaterialEntry): void {
    if (this.#bindings.has(entry)) return;
    this.#bindings.set(entry, { key: "", lease: null });
    setBakeMap(entry, this.#neutral);
  }

  used(entry: ToyMaterialEntry, used: boolean): void {
    const binding = this.#bindings.get(entry);
    if (binding === undefined) return;
    if (used) this.#bind(entry, binding);
    else this.#unbind(entry, binding);
  }

  detach(entry: ToyMaterialEntry): void {
    const binding = this.#bindings.get(entry);
    if (binding === undefined) return;
    this.#unbind(entry, binding);
    this.#bindings.delete(entry);
  }

  /** Releases every bake (the materials stay on the neutral texture). */
  dispose(): void {
    for (const [entry, binding] of this.#bindings) this.#unbind(entry, binding);
    this.#bindings.clear();
  }

  #bind(entry: ToyMaterialEntry, binding: Binding): void {
    const spec = entryBake(this.#recipes, entry.parts.family, entry.bake);
    const key = spec === null ? "" : bakeSpecKey(spec);
    if (key === binding.key && (binding.lease !== null || key === "")) return;
    this.#unbind(entry, binding);
    if (spec === null) return;
    binding.key = key;
    binding.lease = this.#runner.acquire(spec, (texture) => setBakeMap(entry, texture));
    setBakeMap(entry, binding.lease.texture);
  }

  #unbind(entry: ToyMaterialEntry, binding: Binding): void {
    binding.lease?.release();
    binding.lease = null;
    binding.key = "";
    setBakeMap(entry, this.#neutral);
  }
}

function setBakeMap(entry: ToyMaterialEntry, texture: Texture): void {
  entry.handle.uniforms.bakeMap.value = texture;
}
