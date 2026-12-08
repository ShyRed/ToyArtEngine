/**
 * Render Components `grassField` and `grassBender` (REN-38; M21 contract §12.1, ADR 0127): a field
 * of grass blades over an area with a painted density grid, and the Entities that bend nearby
 * blades away (Characters, rolling props). Visual; headless Games keep the Entities and draw
 * nothing.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Longest `density.data` string (base64 of the density bytes). */
const MAX_DENSITY_CHARS = 1 << 18;

/** A field of grass blades over an area; density painted per cell. */
export const GrassField = defineComponent("grassField", {
  doc: "A field of grass blades over an area; density painted per cell.",
  visual: true,
  fields: {
    size: field.vec2({
      default: { x: 16, y: 16 },
      unit: "m",
      doc:
        "Field size in m (x, z), centred on the transform; the field follows the ground below each blade.",
    }),
    density: field.object({
      cellM: field.number({ default: 0.5, min: 0.05, max: 16, unit: "m" }),
      data: field.string({
        maxLength: MAX_DENSITY_CHARS,
        doc: 'Row-major density bytes (0 = none, 255 = full) as base64; "" = full everywhere.',
      }),
    }, { doc: "Density grid of cellM cells." }),
    bladesPerM2: field.number({
      default: 400,
      min: 0,
      max: 4000,
      doc: "Blades per m² at density 255 and high (scaled by the Quality budget).",
    }),
    height: field.number({ default: 0.18, min: 0.01, max: 4, unit: "m" }),
    colorSlot: field.string({
      default: "felt-grass",
      maxLength: 64,
      doc: "Palette Slot of the ground below; tips are lighter, roots take aoTint.",
    }),
    wind: field.number({ default: 1, min: 0, max: 2, doc: "× WIND_DEFAULTS." }),
    seed: field.integer({ default: 1 }),
  },
});

/** Bends nearby grass blades away (Characters, rolling props). */
export const GrassBender = defineComponent("grassBender", {
  doc: "Bends nearby grass blades away (Characters, rolling props).",
  visual: true,
  fields: {
    radius: field.number({ default: 0.5, min: 0, max: 8, unit: "m" }),
    strength: field.number({ default: 1, min: 0, max: 1 }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    grassField: ComponentData<typeof GrassField>;
    grassBender: ComponentData<typeof GrassBender>;
  }
}
