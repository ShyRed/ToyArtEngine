/**
 * Component `recipe` (PROC-02; M11 contract §6.4): a Recipe placed in a Level. Render generates
 * its output; the Level stores only this data.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** A Recipe placed at the Entity: its name, seed, param overrides and area. */
export const RecipeComponent = defineComponent("recipe", {
  doc: "A Recipe placed at the Entity; its generated content is derived render state.",
  version: 1,
  fields: {
    recipe: field.string({ default: "", doc: "Recipe name; empty generates nothing." }),
    seed: field.integer({ default: 0, min: 0, max: 4294967295, doc: "The Recipe seed." }),
    overrides: field.record(
      field.variant("kind", {
        number: { value: field.number() },
        string: { value: field.string() },
        boolean: { value: field.boolean() },
      }, { default: "number" }),
      {
        doc:
          'Param overrides: "param", "<stepId>.<param>" or "<recipeName>.<param>" to a typed value.',
      },
    ),
    size: field.vec2({
      default: { x: 64, y: 64 },
      unit: "m",
      doc: "Area for step Recipes in local XZ (y is the Z extent).",
    }),
    avoid: field.enum(["auto", "none"], {
      default: "auto",
      doc: "auto: keep scatter clear of colliders, spawn points and Kit Grid cells.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    recipe: ComponentData<typeof RecipeComponent>;
  }
}
