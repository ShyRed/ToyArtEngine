/**
 * Style Zones (STY-07, M03 contract §4.5): volumes that blend a style regionally, and the anchor
 * Entity whose position drives them. Both are visual Components (§2.1).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** A volume that blends a style regionally (cave darker, meadow warmer). Axis-aligned in M03. */
export const StyleZone = defineComponent("styleZone", {
  doc:
    "Volume whose Style Layer weight rises from 0 at its border to `weight` at `falloff` meters inside.",
  visual: true,
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    /** Box: full size (m). Sphere: radius = size.x. Negative components count as 0 (zone_weight.ts). */
    size: field.vec3({ default: { x: 8, y: 8, z: 8 }, unit: "m" }),
    falloff: field.number({ default: 8, unit: "m", min: 0, doc: "0 = hard edge." }),
    /** A layer id registered with style.registry.register, or a Style Preset id (the full preset as a layer). */
    style: field.string({ default: "" }),
    weight: field.number({ default: 1, min: 0, max: 1 }),
    /** 0..99, added to the zone band (100). Higher draws later. */
    priority: field.integer({ default: 0, min: 0, max: 99 }),
  },
});

/** Marks the Entity whose transform.position drives Style Zones (the Player). Root Entities only. */
export const StyleAnchor = defineComponent("styleAnchor", {
  doc: "Marks the Entity whose position drives Style Zones (the Player).",
  visual: true,
  fields: {},
});

declare module "@toyart/core" {
  interface ComponentTypes {
    styleZone: ComponentData<typeof StyleZone>;
    styleAnchor: ComponentData<typeof StyleAnchor>;
  }
}
