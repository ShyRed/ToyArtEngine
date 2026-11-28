/**
 * Schema of the `outline` and `rim` sections (STY-01; M03 additions).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { ratio } from "./field_helpers.ts";

/** The `outline.targets` members, in documentation order. */
export const OUTLINE_TARGETS = [
  "characters",
  "interactive",
  "collectibles",
  "hazards",
  "environment",
] as const;

/** Fields of OutlineStyle. */
export const outlineFields = {
  enabled: field.boolean({ doc: "Inverted-hull outlines on or off (a weight)." }),
  targets: field.list(field.enum(OUTLINE_TARGETS, { doc: "Outline target group." }), {
    maxLength: OUTLINE_TARGETS.length,
    doc: "Which groups get outlines (one weight per member).",
  }),
  widthPx: field.number({ min: 0, max: 8, unit: "px", doc: "Width at 1080p reference height." }),
  opacity: ratio("Outline opacity."),
  darken: ratio("OKLab L multiplier of the base color."),
  chroma: ratio("OKLab C multiplier of the base color.", 2),
  hueDeg: field.number({ min: 0, max: 360, unit: "deg", doc: "Hue the outline is pulled toward." }),
  playerOpacity: ratio('Opacity for readability role "player".'),
  huePull: ratio("Fraction of the shortest hue path toward hueDeg."),
} satisfies Fields;

/** Fields of RimStyle. */
export const rimFields = {
  power: field.number({ min: 0, max: 10, doc: "Fresnel exponent." }),
  intensity: ratio("Rim intensity."),
  color: field.color({
    default: "rim",
    doc: "Rim color: a StyleColor (hex, palette key or slot).",
  }),
  mask: field.range({
    default: [-0.2, 0.4],
    min: -1,
    max: 1,
    doc: "smoothstep(mask[0], mask[1], keyN·L).",
  }),
  environmentScale: ratio('Rim multiplier for readability role "environment".'),
} satisfies Fields;
