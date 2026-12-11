/**
 * Render Component `decal` (M16 contract §16, REN-16): a texture projected onto the surfaces inside
 * a box, built once per decal by the lazy decal renderer (`decal_renderer.ts`, loaded by `import()`
 * on the first decal Entity). Visual (excluded from `hashWorld`), never saved (`persist: false`) and
 * not replicated; headless Games keep decal Entities and draw nothing.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import type { QualityLevel } from "../quality.ts";

/** A texture projected onto the surfaces inside a box (the transform faces into the surface). */
export const Decal = defineComponent("decal", {
  doc:
    "A texture projected onto the surfaces inside a box (paint splats, footprints, scorch marks); optionally fades out after lifetimeS.",
  visual: true,
  persist: false,
  fields: {
    texture: field.assetId("texture"),
    size: field.vec3({
      default: { x: 1, y: 0.5, z: 1 },
      unit: "m",
      doc: "Projector box: x, y = depth along the normal, z.",
    }),
    color: field.color({ default: "#ffffff" }),
    opacity: field.number({ default: 1, min: 0, max: 1 }),
    lifetimeS: field.number({ default: 0, min: 0, unit: "s", doc: "0 = permanent." }),
    fadeOutS: field.number({ default: 1, min: 0, unit: "s" }),
    order: field.integer({ default: 0, doc: "Draw order among overlapping decals." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    decal: ComponentData<typeof Decal>;
  }
}

/**
 * Most decals drawn per Quality Preset (TUNED); over the limit the oldest starts its fade at once.
 * Since M21 (§3.2) `ultra` draws as many as `high`.
 */
export const DECAL_LIMITS: Readonly<Record<QualityLevel, number>> = /* @__PURE__ */ Object.freeze({
  low: 32,
  medium: 64,
  high: 128,
  ultra: 128,
});
