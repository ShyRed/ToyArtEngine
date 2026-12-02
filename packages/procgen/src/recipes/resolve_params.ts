/**
 * Recipe resolution (M11 contract §6.3): Generator defaults ← extends chain (root first) ← the
 * Recipe's params ← overrides; then `[min, max]` ranges sampled per seed, then schema validation.
 *
 * @module
 */

import {
  createData,
  type FieldDef,
  type Fields,
  type Seed,
  SeededRandom,
  validateData,
  type ValidationProblem,
} from "@toyart/core";
import type { Generator } from "../generator.ts";
import type { GeneratorRegistry } from "../generator_registry.ts";
import { procgenErrors } from "../procgen_errors.ts";
import { paramSeed } from "../seeds/seed_hierarchy.ts";
import type { RecipeDocument } from "./recipe_document.ts";
import type { RecipeLibrary } from "./recipe_library.ts";

/** A single-Generator Recipe ready to run. */
export interface ResolvedRecipe {
  readonly name: string;
  readonly generator: string;
  readonly generatorVersion: number;
  readonly seed: Seed;
  /** Complete, validated, defaults filled, ranges sampled, Recipe params resolved. */
  readonly params: Readonly<Record<string, unknown>>;
  /** Resolved Recipes named by the Generator's `recipeParams`, by param name. */
  readonly recipes: Readonly<Record<string, ResolvedRecipe>>;
}

/** Options of {@link resolveRecipe}. */
export interface ResolveRecipeOptions {
  /** The seed; default the Recipe's, else 0. */
  readonly seed?: Seed;
  /** Param values that win over the Recipe's (plain param names). */
  readonly overrides?: Readonly<Record<string, unknown>>;
}

/**
 * Resolves a single-Generator Recipe. Order: Generator defaults ← extends chain (root first) ← the
 * Recipe's params ← overrides. Then every number or integer field whose value is a [min, max] pair
 * is sampled with SeededRandom(paramSeed(seed, field)) (integers inclusive); then validateData
 * (TAE7902 listing every problem). Generator Version mismatch: TAE7907. Unknown params or bad
 * ranges: TAE7904. An extends or Recipe-param loop: TAE7908.
 */
export function resolveRecipe(
  library: RecipeLibrary,
  generators: GeneratorRegistry,
  name: string,
  options: ResolveRecipeOptions = {},
): ResolvedRecipe {
  return resolveWithin(library, generators, name, options, []);
}

function resolveWithin(
  library: RecipeLibrary,
  generators: GeneratorRegistry,
  name: string,
  options: ResolveRecipeOptions,
  visiting: readonly string[],
): ResolvedRecipe {
  if (visiting.includes(name)) throw procgenErrors.recipeCycle({ chain: [...visiting, name] });
  const document = library.get(name);
  if (document.generator === null) {
    throw procgenErrors.invalidRecipe({
      name,
      reason: "a step Recipe has no Generator params to resolve (run it with runRecipe)",
    });
  }
  const generator = generators.get(document.generator);
  const chain = extendsChain(library, document);
  for (const link of chain) checkLink(link, generator);

  const seed = (options.seed ?? document.seed ?? 0) >>> 0;
  const params = resolveGeneratorParams(
    generator,
    [
      ...chain.map((link) => link.params),
      options.overrides ?? {},
    ],
    seed,
    name,
  );

  const recipes: Record<string, ResolvedRecipe> = {};
  for (const param of generator.recipeParams ?? []) {
    const value = params[param];
    if (typeof value !== "string" || value === "") continue;
    recipes[param] = resolveWithin(library, generators, value, {
      seed: paramSeed(seed, param),
    }, [...visiting, name]);
  }
  return {
    name,
    generator: generator.name,
    generatorVersion: generator.version,
    seed,
    params,
    recipes,
  };
}

/**
 * Complete params of `generator` from partial `layers` (later layers win): unknown params and bad
 * ranges are TAE7904 (labelled with `recipe`), `[min, max]` pairs of number and integer fields are
 * sampled with SeededRandom(paramSeed(seed, field)), then every value is schema-checked (TAE7902).
 * Recipe steps use it with their step Seed.
 */
export function resolveGeneratorParams(
  generator: Generator,
  layers: readonly Readonly<Record<string, unknown>>[],
  seed: Seed,
  recipe: string,
): Record<string, unknown> {
  const fields = generator.params as Fields;
  const merged: Record<string, unknown> = {};
  for (const layer of layers) Object.assign(merged, layer);

  const problems: ValidationProblem[] = [];
  for (const key of Object.keys(merged)) {
    if (!Object.hasOwn(fields, key)) {
      problems.push({ path: key, message: `unknown param "${key}"` });
    }
  }
  for (const [key, value] of Object.entries(merged)) {
    const def = fields[key];
    if (def !== undefined && Array.isArray(value)) {
      const sampled = sampleRange(def, key, value, seed, problems);
      if (sampled !== undefined) merged[key] = sampled;
    }
  }
  if (problems.length > 0) {
    throw procgenErrors.invalidRecipe({
      name: recipe,
      reason: `${problems.length} problem(s)`,
    }, problems);
  }

  const invalid = validateData(fields, { ...createData(fields), ...merged });
  if (invalid.length > 0) {
    throw procgenErrors.invalidGenerator({
      name: generator.name,
      reason: `Recipe "${recipe}": ${invalid.map((p) => `${p.path}: ${p.message}`).join("; ")}`,
    }, invalid);
  }
  return createData(fields, merged as never) as Record<string, unknown>;
}

/** The extends chain of `document`, root first, ending with `document`. A loop: TAE7908. */
function extendsChain(library: RecipeLibrary, document: RecipeDocument): RecipeDocument[] {
  const chain = [document];
  const names = [document.name];
  let current = document;
  while (current.extends !== null) {
    if (names.includes(current.extends)) {
      throw procgenErrors.recipeCycle({ chain: [...names, current.extends] });
    }
    current = library.get(current.extends);
    names.push(current.name);
    chain.unshift(current);
  }
  return chain;
}

/** Every link of a chain names the same Generator at its registered version. */
function checkLink(link: RecipeDocument, generator: Generator): void {
  if (link.generator !== generator.name) {
    throw procgenErrors.invalidRecipe({
      name: link.name,
      reason: `extends must stay within one Generator (${link.generator} is not ${generator.name})`,
    });
  }
  if (link.generatorVersion !== generator.version) {
    throw procgenErrors.generatorVersionMismatch({
      recipe: link.name,
      generator: generator.name,
      expected: generator.version,
      actual: link.generatorVersion ?? 0,
    });
  }
}

/** Samples a `[min, max]` pair of a number or integer field; pushes a problem when it is bad. */
function sampleRange(
  def: FieldDef,
  key: string,
  pair: readonly unknown[],
  seed: Seed,
  problems: ValidationProblem[],
): number | undefined {
  if (def.kind !== "number" && def.kind !== "integer") return undefined; // a list or range value
  const [min, max] = pair;
  const integer = def.kind === "integer";
  const valid = pair.length === 2 && typeof min === "number" && typeof max === "number" &&
    Number.isFinite(min) && Number.isFinite(max) &&
    (!integer || (Number.isSafeInteger(min) && Number.isSafeInteger(max)));
  if (!valid) {
    problems.push({ path: key, message: "a range is a [min, max] pair of numbers" });
    return undefined;
  }
  const low = min as number;
  const high = max as number;
  if (low > high) {
    problems.push({ path: key, message: `range min ${low} is greater than max ${high}` });
    return undefined;
  }
  if ((def.min !== undefined && low < def.min) || (def.max !== undefined && high > def.max)) {
    problems.push({
      path: key,
      message: `range [${low}, ${high}] leaves the field's bounds [${def.min ?? "-∞"}, ${
        def.max ?? "∞"
      }]`,
    });
    return undefined;
  }
  const random = new SeededRandom(paramSeed(seed, key));
  return integer ? random.int(low, high) : random.range(low, high);
}
