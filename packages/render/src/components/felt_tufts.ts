/**
 * Render Component `feltTufts` (M03 contract §9.4): cosmetic felt tufts scattered over a rectangle
 * (diorama.md felt recipe step 5). Visual; headless Games keep the Entity and draw nothing.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Cosmetic felt tufts scattered over a rectangle at the Entity, drawn as one instanced object. */
export const FeltTufts = defineComponent("feltTufts", {
  doc:
    "Cosmetic felt tufts scattered over a rectangle at the Entity, drawn as one instanced object.",
  visual: true,
  fields: {
    width: field.number({ default: 8, unit: "m", min: 0, max: 64 }),
    depth: field.number({ default: 6, unit: "m", min: 0, max: 64 }),
    /** Clusters per m² on `high`; × quality.scatterDensity (diorama.md: 2 / 6 / 12). */
    density: field.number({ default: 12, min: 0, max: 24, doc: "Clusters per square meter." }),
    seed: field.integer({ default: 1 }),
    color: field.color({ default: "felt-grass" }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    feltTufts: ComponentData<typeof FeltTufts>;
  }
}
