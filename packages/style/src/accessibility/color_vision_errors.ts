/**
 * The colour vision error catalog (A11Y-02; M18 contract §13.2, §18): TAE4014, raised by the
 * colour vision check of `checkStylePreset`. It lives apart from `style_errors.ts` so Games that
 * never run the check do not ship its text (M18 §2.3); `tools/catalog.ts` adds it to the engine
 * catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const colorVisionErrorTemplates = {
  signalColorsTooClose: /* @__PURE__ */ errorTemplate<{ preset: string; mode: string }>()({
    code: "TAE4014",
    title: "Signal colours too close for a colour vision mode",
    level: "error",
    what: (p) =>
      `Style Preset "${p.preset}" with colour vision mode ${p.mode}: some signal colours are too close.`,
    why: () =>
      "Simulated for the mode, every pair of Signal Slots needs an OKLab difference of at least 0.10, and each Signal Slot at least 0.08 to the ground slots, or Players with that colour vision cannot tell the signals apart.",
    fix: () =>
      "Change the listed slots in the colorVision.<mode> Style Layer (or the preset's palette) until the problems below are gone.",
  }),
} as const;

/** Typed factories for the colour vision errors. */
export const colorVisionErrors = defineErrors(colorVisionErrorTemplates);
