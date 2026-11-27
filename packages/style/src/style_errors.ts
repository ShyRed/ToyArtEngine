/**
 * The style error catalog (TAE4xxx). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const styleErrorTemplates = {
  invalidStylePreset: errorTemplate<{ id: string }>()({
    code: "TAE4001",
    title: "Invalid Style Preset",
    level: "error",
    what: (p) => `Style Preset "${p.id}" is invalid.`,
    why: () =>
      "Every field must match stylePresetFields (ranges, #RRGGBB colors), toon shading needs bands, near must be less than far, and every palette needs the gameplay slots.",
    fix: () => "Fix each problem listed below.",
  }),
  unknownPaletteSlot: errorTemplate<
    { slot: string; preset: string; candidates: readonly string[] }
  >()({
    code: "TAE4002",
    title: "Unknown palette slot",
    level: "error",
    what: (p) => `Palette slot "${p.slot}" in Style Preset "${p.preset}".`,
    why: (p) => `The active palette has no slot with this id.${hint(p.candidates)}`,
    fix: () =>
      "Use a slot id from style.preset.palette.slots, a #RRGGBB color, or add the slot with styleOverrides.",
  }),
  unknownStylePreset: errorTemplate<{ id: string; candidates: readonly string[] }>()({
    code: "TAE4003",
    title: "Unknown Style Preset",
    level: "error",
    what: (p) => `Style Preset "${p.id}".`,
    why: (p) => `No shipped Style Preset has this id (M01 ships "diorama").${hint(p.candidates)}`,
    fix: () => 'Use "diorama", or pass a complete StylePreset object.',
  }),
  unsupportedStyleOverride: errorTemplate<{ palette: string }>()({
    code: "TAE4004",
    title: "Unsupported style override",
    level: "error",
    what: (p) => `A style override names the palette id "${p.palette}".`,
    why: () => "Registered palette ids in overrides arrive with Preset Blends (STY-04, M03).",
    fix: () => "Pass the palette as an object instead: { palette: { slots: { ... } } }.",
  }),
} as const;

/** Typed factories for every style error. */
export const styleErrors = defineErrors(styleErrorTemplates);
