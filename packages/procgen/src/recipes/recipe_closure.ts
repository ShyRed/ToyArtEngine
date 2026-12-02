/**
 * The Recipe closure of one run (M11 contract §6.2, §7): every Recipe a run of `name` reads, so a
 * worker, a bake or `procgen:bake --verify` can rebuild its library from the closure alone.
 *
 * Besides the references the documents write (extends, placements, string params naming a
 * registered Recipe), a run also reads the Recipes its Generators' `recipeParams` name through a
 * Generator default or an override. Those are found by walking the run like `runRecipe` does: the
 * root gets the plain overrides (plus the ones scoped to its name), a placed Recipe the ones scoped
 * to its name, a Recipe named by a Recipe param none.
 *
 * @module
 */

import { createData, type Fields } from "@toyart/core";
import type { GeneratorRegistry } from "../generator_registry.ts";
import type { RecipeDocument } from "./recipe_document.ts";
import { overridesFor, splitOverrides } from "./recipe_overrides.ts";

/** What the walk reads from the library. */
export interface ClosureSource {
  has(name: string): boolean;
  /** Unknown: TAE7905. */
  get(name: string): RecipeDocument;
}

/** Options of a run's closure. */
export interface RecipeClosureOptions {
  /**
   * The Generators the run resolves with. With them the closure also holds every Recipe that a
   * `recipeParams` param names through its Generator default or `overrides`; without them only
   * the references written in the documents count. Generation jobs and bakes pass them.
   */
  readonly generators?: GeneratorRegistry;
  /** The run's overrides, keyed as runRecipe takes them ("param", "<recipeName>.<param>"). */
  readonly overrides?: Readonly<Record<string, unknown>>;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Every string value of a params record. */
function stringValues(values: Readonly<Record<string, unknown>>): string[] {
  return Object.values(values).filter((value): value is string => typeof value === "string");
}

/**
 * The closure of a run of `name`, sorted by name. An unknown Recipe reached through extends or a
 * placement: TAE7905 (from `source.get`). A Recipe param naming an unregistered Recipe is left out
 * (the run reports it).
 */
export function recipeClosure(
  source: ClosureSource,
  name: string,
  options: RecipeClosureOptions = {},
): RecipeDocument[] {
  const reached = new Map<string, RecipeDocument>();
  const walked = new Set<string>();
  const split = splitOverrides(options.overrides ?? {});
  const generators = options.generators;

  /** Adds `recipe` and every Recipe it reaches when run with `overrides` (plain param names). */
  function visit(recipe: string, overrides: Readonly<Record<string, unknown>>): void {
    const key = `${recipe}\n${JSON.stringify(overrides)}`;
    if (walked.has(key)) return;
    walked.add(key);
    const document = source.get(recipe);
    const chain = extendsChain(document);
    for (const link of chain) reached.set(link.name, link);
    for (const link of chain) {
      for (const value of stringValues(link.params)) {
        if (source.has(value)) visit(value, {});
      }
    }
    for (const step of document.steps) {
      for (const value of stringValues(step.params)) if (source.has(value)) visit(value, {});
      for (const placement of step.place) {
        visit(placement.recipe, overridesFor(split, placement.recipe));
      }
    }
    if (document.generator === null || generators === undefined) return;
    if (!generators.has(document.generator)) return;
    const generator = generators.get(document.generator);
    const recipeParams = generator.recipeParams ?? [];
    if (recipeParams.length === 0) return;
    const merged: Record<string, unknown> = { ...createData(generator.params as Fields) };
    for (const link of chain) Object.assign(merged, link.params);
    Object.assign(merged, overrides);
    for (const param of recipeParams) {
      const value = merged[param];
      if (typeof value === "string" && value !== "" && source.has(value)) visit(value, {});
    }
  }

  /** `document` and its extends chain, root first; stops at a loop (resolution reports it). */
  function extendsChain(document: RecipeDocument): RecipeDocument[] {
    const chain = [document];
    let current = document;
    while (current.extends !== null && !chain.some((link) => link.name === current.extends)) {
      current = source.get(current.extends);
      chain.unshift(current);
    }
    return chain;
  }

  const root = source.get(name);
  visit(name, root.generator === null ? {} : { ...split.plain, ...overridesFor(split, name) });
  return [...reached.values()].sort((a, b) => compareText(a.name, b.name));
}
