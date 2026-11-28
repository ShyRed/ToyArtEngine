/**
 * Schema of the `shading` section (STY-01; M03 adds `edgeHighlight`).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { ratio } from "./field_helpers.ts";

/** Fields of ShadingStyle. */
export const shadingFields = {
  mode: field.enum(["soft", "toon"], {
    doc: "Diffuse model; a weight toonMix in the Style Vector (soft 0, toon 1).",
  }),
  wrap: ratio("Half-Lambert wrap (fake subsurface softness).", 0.5),
  bands: field.optional(field.object({
    thresholds: field.list(ratio("Band threshold on the wrapped N·L."), {
      maxLength: 4,
      doc: "Ascending band thresholds; one fewer than values.",
    }),
    values: field.list(ratio("Band brightness."), {
      maxLength: 5,
      doc: "Brightness of each band (2..5 bands).",
    }),
    softness: ratio("Smoothstep width between bands."),
  }, { doc: 'Toon band ramp; required when mode is "toon".' })),
  specular: field.optional(field.object({
    threshold: ratio("Specular blob threshold."),
    softness: ratio("Specular blob edge softness."),
    intensity: ratio("Specular blob intensity.", 2),
  }, { doc: "Toon specular blob." })),
  gradient: field.object({
    top: field.number({ min: -1, max: 1, doc: "OKLab L offset at the top of an object." }),
    bottom: field.number({ min: -1, max: 1, doc: "OKLab L offset at the bottom of an object." }),
    hueShiftDeg: field.number({
      min: -180,
      max: 180,
      unit: "deg",
      doc: "Bottom hue shift toward the shadow tint hue.",
    }),
  }, { doc: "Vertical surface gradient (principles.md §6)." }),
  edgeHighlight: field.number({
    min: 0,
    max: 0.5,
    doc: "Painted edge highlight on convex edges, OKLab L (principles.md §6).",
  }),
} satisfies Fields;
