/**
 * The device loss error catalog (REN-29; M18 contract §9.2, §18): TAE2018 and TAE2019. Raised only
 * by the lazy recovery chunk, so it lives apart from `render_errors.ts` and loads with it (M18
 * §2.3); `tools/catalog.ts` adds it to the engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const deviceLossErrorTemplates = {
  recoveryFailed: /* @__PURE__ */ errorTemplate<{ backend: string; cause: unknown }>()({
    code: "TAE2018",
    title: "Renderer recovery failed",
    level: "error",
    what: (p) => `Recreating the ${p.backend} renderer after a device loss failed.`,
    why: () =>
      "After a lost GPU device the engine creates a new renderer on the same canvas and rebuilds the render state from Components; that step threw, so nothing can be drawn.",
    fix: () =>
      "Reload the page (the error Screen offers it). If it repeats, update the GPU driver or try ?renderer=webgl2, and report the cause below.",
  }),
  deviceLostTooOften: /* @__PURE__ */ errorTemplate<{ losses: number; windowS: number }>()({
    code: "TAE2019",
    title: "GPU device lost too often",
    level: "error",
    what: (p) => `The GPU device was lost ${p.losses} times within ${p.windowS} s.`,
    why: () =>
      "More than 3 losses within 60 s means the device keeps failing; recovering again would loop, so drawing stays stopped.",
    fix: () =>
      "Reload the page (the error Screen offers it); lower the Quality Preset or try ?renderer=webgl2 if the GPU is overloaded.",
  }),
} as const;

/** Typed factories for the device loss errors. */
export const deviceLossErrors = defineErrors(deviceLossErrorTemplates);
