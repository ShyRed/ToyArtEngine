/**
 * Render Component `contactShadow` (REN-37; M21 contract §8.2): optional blob shape and contact
 * settings. Entities without it keep M03 behaviour (disc, footprint from bounds). Visual; headless
 * Games keep the Entity and draw nothing.
 *
 * - Implementation note (Seed): a field default is one value, so `ao` defaults to true; the
 *   renderer treats it as false on Entities with a dynamic body, as the contract's default says.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Optional shape and contact settings; Entities without it keep M03 behaviour (disc, footprint from bounds). */
export const ContactShadow = defineComponent("contactShadow", {
  doc:
    "Optional blob shadow shape and contact-AO settings; Entities without it keep the disc blob from their bounds.",
  visual: true,
  fields: {
    shape: field.enum(["auto", "disc", "capsule", "oval"], {
      default: "auto",
      doc: "auto: oval when the footprint aspect > 1.3, else disc.",
    }),
    scale: field.vec2({
      default: { x: 1, y: 1 },
      doc: "Footprint scale over the bounds-derived size.",
    }),
    ao: field.boolean({
      default: true,
      doc: "Static props: draw a soft contact-AO decal; ignored on Entities with a dynamic body.",
    }),
    aoStrength: field.number({
      default: 0.6,
      min: 0,
      max: 1,
      doc: "Darkness of the AO decal (× lighting.shadows.aoStrength).",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    contactShadow: ComponentData<typeof ContactShadow>;
  }
}
