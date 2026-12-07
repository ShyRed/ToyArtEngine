/**
 * The hold-to-toggle error catalog (A11Y-07; M18 contract §13.6, §18): TAE3022. It lives apart
 * from `input_errors.ts` so Games without `input.toggleActions` do not ship its text (M18 §2.3);
 * `tools/catalog.ts` adds it to the engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const toggleActionsErrorTemplates = {
  toggleActionNotButton: /* @__PURE__ */ errorTemplate<{ action: string; reason: string }>()({
    code: "TAE3022",
    title: "Toggle Action is not a button Action",
    level: "error",
    what: (p) => `input.toggleActions names "${p.action}": ${p.reason}.`,
    why: () =>
      "Hold-to-toggle flips the held state of a button Action; Axes and unknown names have no held state to flip.",
    fix: () => "List only button Actions that have Bindings in input.toggleActions.",
  }),
} as const;

/** Typed factories for the hold-to-toggle errors. */
export const toggleActionsErrors = defineErrors(toggleActionsErrorTemplates);
