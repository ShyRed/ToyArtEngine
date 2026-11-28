/**
 * Render Component `model` (REN-28, M04 §12.1): draws an imported glTF mesh Asset with toy
 * materials, skinned when the Asset has a skin. Three-free.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { MATERIAL_FAMILIES } from "@toyart/style";

/** "model": draw an imported glTF Asset. Visual; one renderable per Entity (TAE2015 with mesh or paperCutout). */
export const Model = defineComponent("model", {
  doc:
    "Draws an imported mesh Asset (glTF/GLB) with toy materials; skinned when the Asset has a skin.",
  visual: true,
  fields: {
    asset: field.assetId("mesh", { doc: "The mesh Asset to draw." }),
    texture: field.optional(
      field.assetId("texture", { doc: "Replaces every material's base color map." }),
    ),
    family: field.optional(
      field.enum(MATERIAL_FAMILIES, { doc: "Overrides every material's Material Family." }),
    ),
    color: field.optional(
      field.color({ doc: "Overrides every material's color (Palette Slot or hex)." }),
    ),
    offset: field.object({
      position: field.vec3({ unit: "m" }),
      rotationDeg: field.vec3({ unit: "deg" }),
      scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
    }),
    castShadow: field.boolean({ default: true }),
    receiveShadow: field.boolean({ default: true }),
    layer: field.enum(["props", "decor", "editor", "debug"], { default: "props" }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    model: ComponentData<typeof Model>;
  }
}
