/**
 * Render Components (three-free, registered in headless Games too): `mesh`, `camera`, `light`.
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

/** The view; the rig follows the Perspective and takes pitch, FOV, distance and springs from style.camera. */
export const Camera = defineComponent("camera", {
  doc:
    "The view. The rig follows the Perspective; pitch, FOV, distance and springs come from style.camera.",
  fields: {
    follow: field.entity({
      doc:
        "Entity to follow (aim point = its position + style.camera.targetHeight). Null: aim at this Entity's transform, else the origin.",
    }),
    zoom: field.number({ default: 1, min: 0.5, max: 2, doc: "Multiplies style.camera.distance." }),
    yawDeg: field.number({ unit: "deg", doc: "Added to style.camera.yawDeg." }),
    active: field.boolean({
      default: true,
      doc: "Exactly one active camera is used (lowest id); extras log TAE2003.",
    }),
  },
});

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
    mesh: ComponentData<typeof Mesh>;
    camera: ComponentData<typeof Camera>;
    light: ComponentData<typeof Light>;
  }
}
