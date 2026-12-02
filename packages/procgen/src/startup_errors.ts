/**
 * The procgen errors the startup part of the package raises (TAE7901–TAE7903, TAE7905, TAE7906,
 * TAE7915, TAE7916): the Generator registry, the Recipe library, the Plugin's lazy loading and
 * its pool size. They are a separate catalog so a Game's eager chunks carry these few texts only;
 * `procgenErrors`
 * (`procgen_errors.ts`, exported by `@toyart/procgen/generators`) holds every TAE79xx code,
 * including these.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The templates of the startup errors (part of `procgenErrorTemplates`). */
export const startupErrorTemplates = {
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
  generatorsNotLoaded: errorTemplate<{ api: string }>()({
    code: "TAE7915",
    title: "Generators not loaded",
    level: "error",
    what: (p) => `${p.api} before loadGenerators(world) resolved.`,
    why: () => "The generation code loads lazily; start() awaits it.",
    fix: () => "Await loadGenerators(world) first.",
  }),
  invalidGenerationPoolSize: errorTemplate<{ site: string; size: string; max: number }>()({
    code: "TAE7916",
    title: "Invalid Generation Pool size",
    level: "error",
    what: (p) => `${p.site} got ${p.size} workers.`,
    why: (p) => `The Generation Pool size is an integer in 0..${p.max}; 0 runs generation inline.`,
    fix: () => "Pass an integer in range, or omit generationWorkers to use the default.",
  }),
} as const;

/** Typed factories for the startup errors (the same codes as `procgenErrors`). */
export const startupErrors = defineErrors(startupErrorTemplates);
