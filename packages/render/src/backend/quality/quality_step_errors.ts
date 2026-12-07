/**
 * The Adaptive Quality step-up message (PERF-08; M18 contract §8.3, §18): TAE2020, logged at info
 * level with its code (catalog level "warn": catalogs know only "error" and "warn"). Raised only by
 * the lazy step-up probe, so it lives apart from `render_errors.ts` (M18 §2.3); `tools/catalog.ts`
 * adds it to the engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const qualityStepErrorTemplates = {
  qualityStepUp: /* @__PURE__ */ errorTemplate<{ from: string; to: string; gpuMs: number }>()({
    code: "TAE2020",
    title: "Quality stepped up",
    level: "warn",
    what: (p) =>
      `GPU time ${
        p.gpuMs.toFixed(1)
      } ms per Frame left headroom; Quality Preset "${p.from}" -> "${p.to}".`,
    why: () =>
      "Dynamic resolution sat at its ceiling for 10 s while GPU time and Frame work stayed at or below 40 % of the frame budget; Adaptive Quality steps up once per Game.",
    fix: () =>
      "None needed; set renderer.autoQuality = false or a fixed quality to keep the preset.",
  }),
} as const;

/** Typed factories for the Adaptive Quality step-up message. */
export const qualityStepErrors = defineErrors(qualityStepErrorTemplates);
