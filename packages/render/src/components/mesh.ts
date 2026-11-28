/**
 * Render Component `mesh` (three-free; M02 schema unchanged in M03 so existing data hashes as before).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { MATERIAL_FAMILIES } from "@toyart/style";

/** A procedural toy shape drawn with the Style Preset's toon material. */
export const Mesh = defineComponent("mesh", {
  doc: "A procedural toy shape drawn with the Style Preset's toon material.",
  fields: {
    shape: field.enum(["roundedBox", "box", "sphere", "capsule", "cylinder", "cone", "torus"], {
      doc: "Fits the bounding box `size`; torus lies in XZ, tube diameter = size.y.",
    }),
    size: field.vec3({
      default: { x: 1, y: 1, z: 1 },
      unit: "m",
      doc: "Bounding size, multiplied by transform.scale.",
    }),
    cornerRadius: field.number({
      default: 0.08,
      min: 0,
      unit: "m",
      doc: "roundedBox corners, cylinder bevel.",
    }),
    color: field.color({ default: "cream", doc: "Palette slot id (preferred) or #RRGGBB." }),
    family: field.enum(MATERIAL_FAMILIES, { default: "vinyl" }),
    offset: field.object({
      position: field.vec3({ unit: "m" }),
      rotationDeg: field.vec3({ unit: "deg", doc: "Euler XYZ, tween-friendly." }),
      scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
    }, {
      doc:
        "Visual-only offset on top of transform (bob, spin, squash). Never read by gameplay or physics.",
    }),
    castShadow: field.boolean({ default: true }),
    receiveShadow: field.boolean({ default: true }),
    layer: field.enum(["props", "decor", "editor", "debug"], {
      doc: "Culling distance class (decor 60 m, props 150 m); editor/debug hidden in Play Mode.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    mesh: ComponentData<typeof Mesh>;
  }
}
