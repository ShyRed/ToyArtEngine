/**
 * Render Component `light` (three-free).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** A local point or spot light. */
export const Light = defineComponent("light", {
  doc:
    "Local point or spot light. Key, hemisphere and ambient light come from the Style Preset. Nearest N to the camera target are lit (Quality Preset: low 1, medium 4, high 8).",
  fields: {
    kind: field.enum(["point", "spot"]),
    color: field.color({ default: "#FFD9A0" }),
    intensity: field.number({ default: 5, min: 0 }),
    range: field.number({ default: 6, min: 0, unit: "m" }),
    angleDeg: field.number({
      default: 45,
      min: 1,
      max: 89,
      unit: "deg",
      doc: "Spot cone half-angle.",
    }),
    castShadow: field.boolean(),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    light: ComponentData<typeof Light>;
  }
}
