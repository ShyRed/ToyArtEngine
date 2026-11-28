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
} as const;

/** Typed factories for every procgen error. */
export const procgenErrors = defineErrors(procgenErrorTemplates);
