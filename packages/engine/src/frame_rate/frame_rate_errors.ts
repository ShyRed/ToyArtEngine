/**
 * The frame rate error catalog (REN-31; M18 contract §7, §18): TAE9047. It lives apart from
 * `engine_errors.ts` (M18 §2.3); `tools/catalog.ts` adds it to the engine catalog. Docs:
 * docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const frameRateErrorTemplates = {
  invalidFrameRateCap: /* @__PURE__ */ errorTemplate<{ site: string; value: string }>()({
    code: "TAE9047",
    title: "Invalid frame rate cap",
    level: "error",
    what: (p) => `${p.site} got ${p.value}.`,
    why: () => 'The Frame Rate Cap is one of "auto", "display", "60" or "30" (strings).',
    fix: () => 'Pass one of "auto", "display", "60" or "30", or omit the option for "auto".',
  }),
} as const;

/** Typed factories for the frame rate errors. */
export const frameRateErrors = defineErrors(frameRateErrorTemplates);
