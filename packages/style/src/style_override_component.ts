/**
 * Per-Entity style (M03 contract §4.6): the visual Component `styleOverride`, read by render.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { MATERIAL_FAMILIES } from "./families.ts";

/** Per-Entity deviation from the Style Preset (family, tint, rim scale, outline policy). */
export const StyleOverrideComponent = defineComponent("styleOverride", {
  doc: "Per-Entity deviation from the Style Preset, read by render (style-system.md).",
  visual: true,
  fields: {
    family: field.optional(field.enum(MATERIAL_FAMILIES)), // replaces mesh.family / paperCutout family
    tint: field.optional(field.color()), // replaces mesh.color (ColorRef)
    rimScale: field.number({ default: 1, min: 0, max: 3 }), // quantized to 0.05 in the material key
    outline: field.enum(["auto", "always", "never"], { default: "auto" }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    styleOverride: ComponentData<typeof StyleOverrideComponent>;
  }
}
