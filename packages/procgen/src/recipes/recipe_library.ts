/**
 * The Recipe library (M11 contract §6.2): the Resource `recipes`, every Recipe a World knows by
 * name, from the engine (shipped Generator Presets) or the Project.
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import type { RecipeDocument } from "./recipe_document.ts";

/** Where a Recipe came from. */
export type RecipeOrigin = "engine" | "project";

/** One row of {@link RecipeLibrary.list}. */
export interface RecipeSummary {
  readonly name: string;
  readonly doc: string;
  readonly tags: readonly string[];
  readonly generator: string | null;
  readonly generatorVersion: number | null;
  readonly origin: RecipeOrigin;
  /** Number of steps (0 for a single-Generator Recipe). */
  readonly steps: number;
}

/** Resource "recipes": every Recipe the World knows, by name. */
export interface RecipeLibrary {
  /**
   * Adds or replaces (same origin). A different document under a name already registered from the
   * other origin, or twice from "project" with different Asset IDs: TAE7906.
   */
  register(document: RecipeDocument, origin: RecipeOrigin): void;
  unregister(name: string): void;
  has(name: string): boolean;
  /** Unknown: TAE7905 with did-you-mean. */
  get(name: string): RecipeDocument;
  /** The origin of a registered Recipe; unknown: TAE7905. */
  originOf(name: string): RecipeOrigin;
  /** Sorted by name; `generator` matches single-Generator Recipes only. */
  list(filter?: { readonly generator?: string; readonly tag?: string }): readonly RecipeSummary[];
  /**
   * The Recipe and every Recipe it reaches (extends, placements and string params naming a
   * registered Recipe, which covers every Generator's `recipeParams`), sorted by name. A reference
   * to an unknown Recipe through extends or a placement: TAE7905.
   */
  closure(name: string): readonly RecipeDocument[];
  /** Changes since creation; bumps on register/unregister (render and editor watch it). */
  readonly revision: number;
}

interface Entry {
  readonly document: RecipeDocument;
  readonly origin: RecipeOrigin;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The document without its envelope `id`/`formerIds`/`$schema`, as comparable JSON text. */
function bodyText(document: RecipeDocument): string {
  const { id: _id, formerIds: _formerIds, $schema: _schema, ...body } = document as
    & RecipeDocument
    & { id?: string; formerIds?: string[]; $schema?: string };
  return JSON.stringify(body);
}

/** The Asset ID of a Project Recipe, or undefined. */
function assetIdOf(document: RecipeDocument): string | undefined {
  return (document as { readonly id?: string }).id;
}

/** Every Recipe name `document` references: extends, placements, string params. */
export function recipeReferences(
  document: RecipeDocument,
): { readonly required: string[]; readonly params: string[] } {
  const required: string[] = [];
  const params: string[] = [];
  if (document.extends !== null) required.push(document.extends);
  const collectParams = (values: Readonly<Record<string, unknown>>) => {
    for (const value of Object.values(values)) if (typeof value === "string") params.push(value);
  };
  collectParams(document.params);
  for (const step of document.steps) {
    collectParams(step.params);
    for (const placement of step.place) required.push(placement.recipe);
  }
  return { required, params };
}

/** A library holding `documents` (origin "engine"). */
export function createRecipeLibrary(documents: readonly RecipeDocument[] = []): RecipeLibrary {
  const byName = new Map<string, Entry>();
  let revision = 0;

  const library: RecipeLibrary = {
    register(document, origin) {
      const existing = byName.get(document.name);
      if (existing !== undefined) {
        const conflict = existing.origin !== origin
          ? bodyText(existing.document) !== bodyText(document)
          : origin === "project" && assetIdOf(existing.document) !== assetIdOf(document);
        if (conflict) {
          throw procgenErrors.duplicateRecipe({
            name: document.name,
            origins: existing.origin === origin
              ? `two Project files: ${assetIdOf(existing.document)}, ${assetIdOf(document)}`
              : `${existing.origin} and ${origin}`,
          });
        }
        if (existing.origin !== origin) return; // the same document from both origins
      }
      byName.set(document.name, { document, origin });
      revision++;
    },
    unregister(name) {
      if (byName.delete(name)) revision++;
    },
    has: (name) => byName.has(name),
    get: (name) => entryOf(name).document,
    originOf: (name) => entryOf(name).origin,
    list(filter) {
      const rows: RecipeSummary[] = [];
      for (const { document, origin } of byName.values()) {
        if (filter?.generator !== undefined && document.generator !== filter.generator) continue;
        if (filter?.tag !== undefined && !document.tags.includes(filter.tag)) continue;
        rows.push({
          name: document.name,
          doc: document.doc,
          tags: document.tags,
          generator: document.generator,
          generatorVersion: document.generatorVersion,
          origin,
          steps: document.steps.length,
        });
      }
      return rows.sort((a, b) => compareText(a.name, b.name));
    },
    closure(name) {
      const reached = new Map<string, RecipeDocument>();
      const pending = [name];
      while (pending.length > 0) {
        const next = pending.pop()!;
        if (reached.has(next)) continue;
        const document = library.get(next);
        reached.set(next, document);
        const { required, params } = recipeReferences(document);
        pending.push(...required);
        for (const param of params) if (byName.has(param)) pending.push(param);
      }
      return [...reached.values()].sort((a, b) => compareText(a.name, b.name));
    },
    get revision() {
      return revision;
    },
  };

  function entryOf(name: string): Entry {
    const entry = byName.get(name);
    if (entry !== undefined) return entry;
    throw procgenErrors.unknownRecipe({
      name: String(name),
      candidates: didYouMean(String(name), [...byName.keys()]),
    });
  }

  for (const document of documents) library.register(document, "engine");
  revision = 0;
  return library;
}
