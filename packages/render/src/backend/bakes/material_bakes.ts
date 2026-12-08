/**
 * Binds Texture Bakes to toy materials (M21 §11.1, §11.2): the {@link ToyMaterialBakeHooks} of the
 * toy material cache. A used entry samples its part's own bake (`MeshData.bake`) or, without one,
 * its Material Family's default bake from style (`materials[family].bake.recipe`, seeded with the
 * family's detail seed; `materials/family_bakes.ts`); an unused entry, a family bake of `"none"` and a bake still in flight
 * sample the neutral 1×1 texture. Only the `bakeMap` texture binding changes, never a graph.
 *
 * The family recipe is a discrete style field: {@link MaterialBakes.applyStyle} re-binds the
 * family-default entries when a Style switch changes it.
 *
 * @module
 */

import type { TextureBakeSpec } from "@toyart/procgen";
import type { MaterialFamilyId } from "@toyart/style";
import type { FamilyBakeRecipes } from "../../materials/family_bakes.ts";
import { familyDetailSeed } from "../../materials/family_params.ts";
import type { ToyMaterialBakeHooks, ToyMaterialEntry } from "../materials/toy_materials.ts";
import type { Texture, ThreeModule } from "../three_types.ts";
import type { BakeLease, BakeRunner } from "./bake_runner.ts";
import { bakeSpecKey } from "./bake_spec_key.ts";
import { neutralBakeTexture } from "./bake_textures.ts";

/** The family's default bake, or null for `"none"` (or before the style is known). */
export function familyDefaultBake(
  recipes: FamilyBakeRecipes | null,
  family: MaterialFamilyId,
): TextureBakeSpec | null {
  const recipe = recipes?.[family];
  if (recipe === undefined || recipe === "none") return null;
  return { recipe, seed: familyDetailSeed(family) };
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

  /** The style's family recipes; re-binds family-default entries whose recipe changed. */
  applyStyle(recipes: FamilyBakeRecipes): void {
    if (recipes === this.#recipes) return;
    this.#recipes = recipes;
    for (const [entry, binding] of this.#bindings) {
      if (entry.bake === null && entry.references > 0) this.#bind(entry, binding);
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
    const spec = entry.bake ?? familyDefaultBake(this.#recipes, entry.parts.family);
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
