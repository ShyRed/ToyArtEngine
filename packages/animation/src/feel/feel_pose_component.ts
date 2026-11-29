/**
 * The derived visual pose of the feel Components (M03 contract §10.2, ADR 0040). Written only by
 * `animation.feel` (postTick), read only by render (interpolated like `transform`). Never authored.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Derived visual-only pose from the feel Components. */
export const FeelPose = defineComponent("feelPose", {
  doc:
    "Derived visual-only pose from the feel Components, written by animation.feel in postTick, read by render (interpolated). Never read by gameplay or physics.",
  visual: true,
  authored: false,
  persist: false,
  fields: {
    position: field.vec3({ unit: "m" }),
    rotationDeg: field.vec3({ unit: "deg" }),
    scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
    pivot: field.enum(["base", "center"], { default: "base" }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    feelPose: ComponentData<typeof FeelPose>;
  }
}
