/**
 * The control widget error catalog (M16 contract §17.2, §22): TAE9410. It lives apart from
 * `ui_errors.ts` so the controls stay tree-shaken out of Games that never use them (§2.3);
 * `tools/catalog.ts` adds it to the engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const controlErrorTemplates = {
  invalidControlOptions: /* @__PURE__ */ errorTemplate<{ control: string; problem: string }>()({
    code: "TAE9410",
    title: "Invalid control options",
    level: "error",
    what: (p) => `${p.control} options are invalid: ${p.problem}.`,
    why: () =>
      "sliderControl needs min < max and step > 0, tabStrip at least 2 tabs and menuList at least one item.",
    fix: () => "Fix the listed option.",
  }),
} as const;

/** Typed factories for every control widget error. */
export const controlErrors = defineErrors(controlErrorTemplates);
