/**
 * Bake verification (PROC-17; M11 contract §14.2): regenerate a baked mesh from its Bake Metadata
 * and compare mesh hashes.
 *
 * @module
 */

import type { GeneratorRegistry } from "../generator_registry.ts";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { procgenErrors } from "../procgen_errors.ts";
import { createRecipeLibrary, type RecipeLibrary } from "../recipes/recipe_library.ts";
import { type ResolvedRecipe, resolveRecipe } from "../recipes/resolve_params.ts";
import { DEFAULT_RECIPE_SIZE } from "../recipes/run_recipe.ts";
import { paramSeed } from "../seeds/seed_hierarchy.ts";
import { type BakeMetadata, readBakeMetadata } from "./bake_metadata.ts";

/**
 * Regenerates from the metadata (see {@link regenerate}) and compares hashGeneratedMesh with the
 * recorded `meshHash`. A Generator Version other than the recorded one, or a Recipe missing from
 * the bake's closure, fails with TAE7914.
 */
export function verifyBake(
  glb: Uint8Array,
  generators: GeneratorRegistry,
): { readonly ok: boolean; readonly expected: string; readonly actual: string } {
  const metadata = readBakeMetadata(glb);
  const mesh = regenerate(metadata, generators);
  const actual = hashGeneratedMesh(mesh);
  return { ok: actual === metadata.meshHash, expected: metadata.meshHash, actual };
}

/**
 * Runs the recorded Generator on the recorded seed and resolved params with the input `runRecipe`
 * gives a single-Generator Recipe: the default area, no avoid shapes, and `recipes` holding every
 * Recipe named by the Generator's `recipeParams`, resolved from the bake's closure exactly as
 * resolveRecipe resolved it (seed `paramSeed(seed, param)`).
 */
export function regenerate(metadata: BakeMetadata, generators: GeneratorRegistry): GeneratedMesh {
  const generator = generators.get(metadata.generator);
  if (generator.version !== metadata.generatorVersion) {
    throw procgenErrors.invalidBakeMetadata({
      file: metadata.recipe,
      reason:
        `baked with ${generator.name}@${metadata.generatorVersion}, ${generator.id} is registered`,
    });
  }
  const library = createRecipeLibrary(metadata.recipes);
  const recipes: Record<string, ResolvedRecipe> = {};
  for (const param of generator.recipeParams ?? []) {
    const name = metadata.params[param];
    if (typeof name !== "string" || name === "") continue;
    recipes[param] = resolveClosureRecipe(library, generators, metadata, name, param);
  }
  return generators.run<GeneratedMesh>(generator.name, metadata.seed, metadata.params, {
    size: DEFAULT_RECIPE_SIZE,
    avoid: [],
    recipes,
  });
}

/** Resolves a Recipe named by a Recipe param; one missing from the closure is TAE7914. */
function resolveClosureRecipe(
  library: RecipeLibrary,
  generators: GeneratorRegistry,
  metadata: BakeMetadata,
  name: string,
  param: string,
): ResolvedRecipe {
  if (!library.has(name)) {
    throw procgenErrors.invalidBakeMetadata({
      file: metadata.recipe,
      reason: `Recipe "${name}" is not in the bake's recipes`,
    });
  }
  return resolveRecipe(library, generators, name, { seed: paramSeed(metadata.seed, param) });
}
