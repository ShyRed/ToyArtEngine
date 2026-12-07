/**
 * The Target Assist error catalog (INP-16; M18 contract §12.6, §18): TAE9048. It lives apart from
 * `engine_errors.ts` (M18 §2.3); `tools/catalog.ts` adds it to the engine catalog. Docs:
 * docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const targetAssistErrorTemplates = {
  invalidTargetAssistOptions: /* @__PURE__ */ errorTemplate<{ site: string }>()({
    code: "TAE9048",
    title: "Invalid target assist options",
    level: "error",
    what: (p) => `${p.site} got invalid Target Assist options.`,
    why: () =>
      "stickyAim.radiusPx must be a number > 0, stickyAim.slowdown a number in 0..1, autoFace.rangeM a number > 0 and autoFace.actions a list of Action names.",
    fix: () => "Fix each problem listed below, or omit the option for its default.",
  }),
} as const;

/** Typed factories for the Target Assist errors. */
export const targetAssistErrors = defineErrors(targetAssistErrorTemplates);
