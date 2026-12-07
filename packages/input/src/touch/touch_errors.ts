/**
 * The Touch Layout error catalog (M18 contract §12.2, §18): TAE3021. It lives apart from
 * `input_errors.ts` so Games that never validate a Touch Layout do not ship its text (M18 §2.3);
 * `tools/catalog.ts` adds it to the engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const touchErrorTemplates = {
  invalidTouchLayout: /* @__PURE__ */ errorTemplate<{ path: string }>()({
    code: "TAE3021",
    title: "Invalid Touch Layout",
    level: "error",
    what: (p) => `The Touch Layout at ${p.path} is invalid.`,
    why: () =>
      "Touch Controls need a known kind, a unique camelCase id, coordinates in 0..1, a sizeRem in 2..12, one binding per button (no binding twice) and zones of one kind that do not overlap.",
    fix: () => "Fix each problem listed below (input.touchLayouts in the Project Definition).",
  }),
} as const;

/** Typed factories for the Touch Layout errors. */
export const touchErrors = defineErrors(touchErrorTemplates);
