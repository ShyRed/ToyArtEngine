/**
 * The procgen error catalog (TAE79xx; M03 contract §14, ADR 0038). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const procgenErrorTemplates = {
  unknownGenerator: errorTemplate<{ name: string; candidates: readonly string[] }>()({
    code: "TAE7901",
    title: "Unknown Generator",
    level: "error",
    what: (p) => `Generator "${p.name}".`,
    why: (p) => `No Generator with this name is registered.${hint(p.candidates)}`,
    fix: () => "Register it (createGame({ generators })) or fix the name.",
  }),
  invalidGenerator: errorTemplate<{ name: string; reason: string }>()({
    code: "TAE7902",
    title: "Invalid Generator",
    level: "error",
    what: (p) => `Generator "${p.name}": ${p.reason}.`,
    why: () => "Generators are named camelCase, versioned with integers >= 1 and schema-checked.",
    fix: () => "Fix the definition or the params; the problems are listed below.",
  }),
  duplicateGenerator: errorTemplate<{ name: string }>()({
    code: "TAE7903",
    title: "Duplicate Generator",
    level: "error",
    what: (p) => `A different Generator named "${p.name}" is already registered.`,
    why: () => "Generator names are unique per registry.",
    fix: () => "Rename it, or bump the version of the one you mean and register only that.",
  }),
  invalidRecipe: errorTemplate<{ name: string; reason: string }>()({
    code: "TAE7904",
    title: "Invalid Recipe",
    level: "error",
    what: (p) => `Recipe "${p.name}": ${p.reason}.`,
    why: () =>
      "Recipes are recipe Data Documents checked against their format and their Generator's params.",
    fix: () => "Fix the Recipe; every problem is listed below.",
  }),
  unknownRecipe: errorTemplate<{ name: string; candidates: readonly string[] }>()({
    code: "TAE7905",
    title: "Unknown Recipe",
    level: "error",
    what: (p) => `Recipe "${p.name}".`,
    why: (p) => `No Recipe with this name is registered.${hint(p.candidates)}`,
    fix: () => "Add the *.recipe.json file to the content folder or fix the name.",
  }),
  duplicateRecipe: errorTemplate<{ name: string; origins: string }>()({
    code: "TAE7906",
    title: "Duplicate Recipe",
    level: "error",
    what: (p) => `Two different Recipes are named "${p.name}" (${p.origins}).`,
    why: () => "Recipe names are unique across the engine and the Project.",
    fix: () => "Rename one of them; the name must match its file name.",
  }),
  generatorVersionMismatch: errorTemplate<
    { recipe: string; generator: string; expected: number; actual: number }
  >()({
    code: "TAE7907",
    title: "Generator Version mismatch",
    level: "error",
    what: (p) =>
      `Recipe "${p.recipe}" was written for ${p.generator}@${p.actual}, but ${p.generator}@${p.expected} is registered.`,
    why: () => "A Generator Version bump changes what the same params produce.",
    fix: (p) =>
      `Review the Recipe's params against ${p.generator}@${p.expected}, then set generatorVersion to ${p.expected}.`,
  }),
  recipeCycle: errorTemplate<{ chain: readonly string[] }>()({
    code: "TAE7908",
    title: "Recipe cycle",
    level: "error",
    what: (p) => `Recipes reference each other in a loop: ${p.chain.join(" -> ")}.`,
    why: () => "extends and placements must form a tree.",
    fix: () => "Remove one reference of the loop.",
  }),
  criticalStepOnClient: errorTemplate<{ recipe: string; step: string }>()({
    code: "TAE7909",
    title: "Critical step on the client",
    level: "error",
    what: (p) => `Recipe "${p.recipe}", step "${p.step}" is critical.`,
    why: () =>
      "Critical Generators run only on the server; clients receive their output (ADR 0017).",
    fix: () => "Supply the step's output as input.critical, or make the step cosmetic.",
  }),
  invalidMeshData: errorTemplate<{ source: string; reason: string }>()({
    code: "TAE7910",
    title: "Invalid mesh data",
    level: "error",
    what: (p) => `${p.source}: ${p.reason}.`,
    why: () =>
      "Generated meshes are tightly packed typed arrays with valid indices, slots and unit normals.",
    fix: () => "Fix the Generator or the primitive arguments; the problems are listed below.",
  }),
  generationFailed: errorTemplate<{ job: string; seed: number; reason: string }>()({
    code: "TAE7911",
    title: "Generation failed",
    level: "error",
    what: (p) => `Generation job ${p.job} (seed ${p.seed}) failed: ${p.reason}.`,
    why: () => "A Generator threw, a worker failed, or the Generation Pool was disposed.",
    fix: () => "Read the cause below; run the same job with generationWorkers: 0 to debug inline.",
  }),
  invalidGrammar: errorTemplate<{ symbol: string; reason: string }>()({
    code: "TAE7912",
    title: "Invalid grammar",
    level: "error",
    what: (p) => `Grammar rule for "${p.symbol}": ${p.reason}.`,
    why: () =>
      "Grammar sizes are positive numbers, param names or relative weights; depth and shape count are limited.",
    fix: () => "Fix the rule in the Generator Preset's rules.",
  }),
  invalidKitGrid: errorTemplate<{ entity: string; reason: string }>()({
    code: "TAE7913",
    title: "Invalid Kit Grid",
    level: "error",
    what: (p) => `Kit Grid ${p.entity}: ${p.reason}.`,
    why: () =>
      "Kit Grid cells are unique, within range, and the kit names a kitPiece Generator Preset.",
    fix: () => "Repaint the cells or fix the kit name.",
  }),
  invalidBakeMetadata: errorTemplate<{ file: string; reason: string }>()({
    code: "TAE7914",
    title: "Invalid Bake Metadata",
    level: "error",
    what: (p) => `Baked asset ${p.file}: ${p.reason}.`,
    why: () =>
      "A baked GLB records its Recipe, Generator Version, seed and mesh hash so it can be regenerated.",
    fix: () => "Bake it again with deno task procgen:bake.",
  }),
} as const;

/** Typed factories for every procgen error. */
export const procgenErrors = defineErrors(procgenErrorTemplates);
