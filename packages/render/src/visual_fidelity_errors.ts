/**
 * The M21 render codes (M21 contract §19): environment map, Texture Bake and Impostor bake
 * failures, the pipeline budget after warm-up, the Texture Bake GPU budget and invalid Grass Field
 * density grids. Raised only by lazy backend code, so they live apart from `render_errors.ts`
 * (M21 §2.3, like the M18 catalogs); `tools/catalog.ts` adds them to the engine catalog. Docs:
 * docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const visualFidelityErrorTemplates = {
  environmentRegenerationFailed: /* @__PURE__ */ errorTemplate<{ reason: string }>()({
    code: "TAE2021",
    title: "Environment map regeneration failed",
    level: "warn",
    what: (p) => `The environment map could not be regenerated: ${p.reason}.`,
    why: () =>
      "The environment light renders the sky into a cube map and PMREMs it when the light changes; this time it failed, so materials use the spherical-harmonics probe only.",
    fix: () =>
      "Nothing to do for Players; report it with renderInfo() if it repeats on a working GPU.",
  }),
  bakeFailed: /* @__PURE__ */ errorTemplate<
    { kind: "texture" | "impostor"; key: string; reason: string }
  >()({
    code: "TAE2022",
    title: "Bake failed",
    level: "warn",
    what: (p) => `The ${p.kind} bake "${p.key}" could not be rendered: ${p.reason}.`,
    why: () =>
      "Texture Bakes and Impostor atlases are rendered on the GPU at load; a failed one falls back to the neutral bake (or the mesh) so the Level still loads.",
    fix: () =>
      "Check the bake spec (TAE7963) and the GPU; report it with renderInfo() if it repeats.",
  }),
  pipelineBudgetExceeded: /* @__PURE__ */ errorTemplate<
    { level: string; quality: string; pipelines: number; budget: number }
  >()({
    code: "TAE2023",
    title: "Pipeline budget exceeded",
    level: "warn",
    what: (p) =>
      `Level "${p.level}" has ${p.pipelines} render pipelines after warm-up on Quality "${p.quality}"; the budget is ${p.budget}.`,
    why: () =>
      "Every pipeline costs a compile; above QualitySettings.pipelineBudget a Level risks compile hitches and long loads.",
    fix: () =>
      "Use fewer Material Family × role × kind combinations in the Level, or merge variants that differ only by data.",
  }),
  bakeBudgetExceeded: /* @__PURE__ */ errorTemplate<
    { level: string; gpuBytes: number; budget: number }
  >()({
    code: "TAE2024",
    title: "Texture Bake budget exceeded",
    level: "warn",
    what: (p) =>
      `Level "${p.level}" needs ${p.gpuBytes} bytes of Texture Bakes; the budget is ${p.budget}, so the largest bakes were halved.`,
    why: () =>
      "QualitySettings.textureBakeGpuBytes caps the GPU memory of one Level's bakes; no bake is dropped, the largest ones get smaller.",
    fix: () =>
      "Share bake specs between parts (identical specs share one texture), or use fewer seeds.",
  }),
  invalidGrassDensity: /* @__PURE__ */ errorTemplate<
    { entity: number; expectedBytes: number; actualBytes: number }
  >()({
    code: "TAE2025",
    title: "Invalid grass density grid",
    level: "error",
    what: (p) =>
      `grassField of Entity ${p.entity}: the density grid has ${p.actualBytes} bytes, its size and cellM need ${p.expectedBytes}; the field is ignored.`,
    why: () =>
      "The density grid is row-major bytes of ceil(size.x / cellM) × ceil(size.y / cellM) cells, as base64.",
    fix: () =>
      'Repaint the field with the editor\'s grass brush, or set density.data to "" (full everywhere).',
  }),
} as const;

/** Typed factories for the M21 render codes. */
export const visualFidelityErrors = defineErrors(visualFidelityErrorTemplates);
