/**
 * Bake verification (PROC-17; M11 contract §14.2): regenerate a baked mesh from its Bake Metadata
 * and compare mesh hashes.
 *
 * @module
 */

import { deriveSeed, type Seed, SeededRandom } from "@toyart/core";
import type { GeneratorRegistry } from "../generator_registry.ts";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { procgenErrors } from "../procgen_errors.ts";
import type { RecipeDocument } from "../recipes/recipe_document.ts";
import { type BakeMetadata, readBakeMetadata } from "./bake_metadata.ts";

/**
 * Regenerates from the metadata with `generators.run(generator, seed, params, input)` and
 * compares hashGeneratedMesh with the recorded `meshHash`. For a Generator with `recipeParams`
 * (building → its Kit Set), `input.recipes[param].params` is that Recipe's params from
 * `metadata.recipes`, `extends` merged root first and `[min, max]` ranges sampled like
 * resolveRecipe (SeededRandom(deriveSeed(seed, "param", field))). A Generator Version other than
 * the recorded one, or a missing Recipe, fails with TAE7914.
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

/** Runs the recorded Generator on the recorded seed, params and closure Recipes. */
export function regenerate(metadata: BakeMetadata, generators: GeneratorRegistry): GeneratedMesh {
  const generator = generators.get(metadata.generator);
  if (generator.version !== metadata.generatorVersion) {
    throw procgenErrors.invalidBakeMetadata({
      file: metadata.recipe,
      reason:
        `baked with ${generator.name}@${metadata.generatorVersion}, ${generator.id} is registered`,
    });
  }
  const recipes: Record<string, { params: Readonly<Record<string, unknown>> }> = {};
  for (const param of generator.recipeParams ?? []) {
    const name = metadata.params[param];
    if (typeof name !== "string") continue;
    recipes[param] = { params: closureParams(generators, metadata.recipes, name, metadata.seed) };
  }
  const input = Object.keys(recipes).length > 0 ? { recipes } : undefined;
  return generators.run<GeneratedMesh>(generator.name, metadata.seed, metadata.params, input);
}

/** A Recipe's params from the closure: extends merged root first, ranges sampled by seed. */
function closureParams(
  generators: GeneratorRegistry,
  closure: readonly RecipeDocument[],
  name: string,
  seed: Seed,
  depth = 0,
): Record<string, unknown> {
  const recipe = closure.find((candidate) => candidate.name === name);
  if (recipe === undefined || depth > 16) {
    throw procgenErrors.invalidBakeMetadata({
      file: name,
      reason: `Recipe "${name}" is not in the bake's recipes`,
    });
  }
  const base = recipe.extends === null
    ? {}
    : closureParams(generators, closure, recipe.extends, seed, depth + 1);
  const params: Record<string, unknown> = { ...base, ...recipe.params };
  if (depth > 0) return params;
  const fields = recipe.generator !== null && generators.has(recipe.generator)
    ? generators.get(recipe.generator).params as Readonly<Record<string, { kind: string }>>
    : {};
  for (const [field, value] of Object.entries(params)) {
    if (!Array.isArray(value) || value.length !== 2 || !value.every((v) => typeof v === "number")) {
      continue;
    }
    const [min, max] = value as [number, number];
    const random = new SeededRandom(deriveSeed(seed, "param", field));
    params[field] = fields[field]?.kind === "integer"
      ? random.int(min, max)
      : random.range(min, max);
  }
  return params;
}
