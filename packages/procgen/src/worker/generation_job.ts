/**
 * Generation jobs and results: the plain data the Generation Pool sends to and receives from its
 * workers (PROC-04; M11 contract §7, ADR 0079).
 *
 * @module
 */

import type { Seed } from "@toyart/core";
import type { GeneratedMesh, MeshData } from "../mesh/mesh_data.ts";
import type { RecipeDocument, RecipeInput, RecipeOutput } from "../recipes/recipe_document.ts";

/** A unit of generation work. */
export type GenerationJob =
  | {
    readonly kind: "recipe";
    readonly recipe: string;
    readonly seed: Seed;
    readonly overrides: Readonly<Record<string, unknown>>;
    readonly input: RecipeInput;
    /**
     * `library.closure(recipe, { generators, overrides })`: the worker builds its own library
     * from these, so they include the Recipes that Generator defaults and overrides name.
     */
    readonly recipes: readonly RecipeDocument[];
  }
  | {
    readonly kind: "generator";
    readonly generator: string;
    readonly seed: Seed;
    readonly params: Readonly<Record<string, unknown>>;
    readonly input?: unknown;
  }
  | {
    /** Merges single-instance meshes into one Static Batch part per family (§11.5). */
    readonly kind: "merge";
    readonly items: readonly { readonly mesh: GeneratedMesh; readonly matrix: Float32Array }[];
  };

/** The result of a job, by kind. */
export type GenerationResult =
  | { readonly kind: "recipe"; readonly output: RecipeOutput }
  | { readonly kind: "generator"; readonly output: unknown }
  | { readonly kind: "merge"; readonly parts: readonly MeshData[] };
