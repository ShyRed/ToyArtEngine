/**
 * Bakes one single-Generator Recipe into a GLB with Bake Metadata (PROC-17, M11 §14.2): resolve
 * the Recipe, run its Generator on the input `runRecipe` gives a single-Generator Recipe, and
 * write the mesh with `writeBakedGlb`. Shared by `procgen:bake` and `procgen:preview --glb`.
 *
 * @module
 */

import type { Seed } from "@toyart/core";
import {
  type BakeMetadata,
  type GeneratedMesh,
  type GeneratorRegistry,
  procgenInfo,
  type RecipeLibrary,
} from "@toyart/procgen";
import {
  DEFAULT_RECIPE_SIZE,
  hashGeneratedMesh,
  procgenErrors,
  resolveRecipe,
  writeBakedGlb,
} from "@toyart/procgen/generators";

/** A baked Recipe: the GLB bytes, its metadata and the mesh. */
export interface BakedRecipe {
  readonly glb: Uint8Array;
  readonly metadata: BakeMetadata;
  readonly mesh: GeneratedMesh;
}

/**
 * Bakes `name` with `seed` and `overrides` (param name → value). A step Recipe, or a Generator
 * that does not output a mesh, fails with TAE7904.
 */
export function bakeRecipe(
  context: { readonly library: RecipeLibrary; readonly generators: GeneratorRegistry },
  name: string,
  seed: Seed,
  overrides: Readonly<Record<string, unknown>> = {},
): BakedRecipe {
  const { library, generators } = context;
  const document = library.get(name);
  if (document.generator === null) {
    throw procgenErrors.invalidRecipe({
      name,
      reason: "a step Recipe cannot be baked; bake one of the Recipes it places",
    });
  }
  const generator = generators.get(document.generator);
  if (generator.output !== "mesh") {
    throw procgenErrors.invalidRecipe({
      name,
      reason: `${generator.id} outputs ${generator.output ?? "data"}, not a mesh`,
    });
  }
  const resolved = resolveRecipe(library, generators, name, { seed, overrides });
  const mesh = generators.run<GeneratedMesh>(resolved.generator, resolved.seed, resolved.params, {
    size: DEFAULT_RECIPE_SIZE,
    avoid: [],
    recipes: resolved.recipes,
  });
  const metadata: BakeMetadata = {
    recipe: name,
    generator: resolved.generator,
    generatorVersion: resolved.generatorVersion,
    seed: resolved.seed,
    params: resolved.params,
    recipes: library.closure(name, { generators, overrides }),
    meshHash: hashGeneratedMesh(mesh),
    procgenVersion: procgenInfo.version,
  };
  return { glb: writeBakedGlb(mesh, metadata), metadata, mesh };
}

/**
 * Parses `key=value` override arguments: the value is JSON when it parses (`3.2`, `true`,
 * `"oak"`, `[1, 2]`), else the plain string.
 */
export function parseOverrides(pairs: readonly string[]): Record<string, unknown> {
  const overrides: Record<string, unknown> = {};
  for (const pair of pairs) {
    const equals = pair.indexOf("=");
    if (equals <= 0) throw new Error(`--override expects key=value, got "${pair}"`);
    const raw = pair.slice(equals + 1);
    let value: unknown = raw;
    try {
      value = JSON.parse(raw);
    } catch {
      // A bare word is a string value.
    }
    overrides[pair.slice(0, equals)] = value;
  }
  return overrides;
}
