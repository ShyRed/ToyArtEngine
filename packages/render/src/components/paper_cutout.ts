/**
 * Render Component `paperCutout` (REN-14, M03 contract §9.1): a flat card with edge thickness, a
 * lighter edge band and an outline. Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { MATERIAL_FAMILIES } from "@toyart/style";

/** Flat card with edge thickness, lighter edge band and outline. */
export const PaperCutout = defineComponent("paperCutout", {
  doc:
    "Flat card with edge thickness, lighter edge band and outline (props, side-scroller layers, effects).",
  visual: true,
  fields: {
    shape: field.enum(["rect", "polygon", "hill", "cloud", "bush", "star"], { default: "rect" }),
    /** polygon only: outline in meters, pivot bottom-center (lowest y = 0), 3..64 points, simple. */
    points: field.list(field.vec2({ unit: "m" }), { maxLength: 64 }),
    /** Width and height for every shape except polygon; components below 0.01 are clamped to 0.01 by render. */
    size: field.vec2({ default: { x: 1, y: 1 }, unit: "m" }),
    /** Seed for the generated shapes (cutoutOutline Generator). */
    seed: field.integer({ default: 1 }),
    color: field.color({ default: "cream" }),
    family: field.enum(MATERIAL_FAMILIES, { default: "paper" }),
    /** 0 = auto: 0.03 m for cards up to 3 m tall, else 1 % of the height (principles.md §5.2). */
    edgeThickness: field.number({ default: 0, unit: "m", min: 0, max: 2 }),
    /** Hull outline width at 1080 p; 0 = none. Color: front L x0.55, hue toward ink (never black). */
    outlinePx: field.number({ default: 1, min: 0, max: 2 }),
    pattern: field.enum(["none", "dots", "stripes", "swirls"], { default: "none" }),
    /** "camera": turned once at spawn to face the Used Camera's look direction (never per Frame). */
    facing: field.enum(["fixed", "camera"], { default: "fixed" }),
    castShadow: field.boolean({ default: true }),
    receiveShadow: field.boolean({ default: true }),
    layer: field.enum(["props", "decor"], { default: "props" }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    paperCutout: ComponentData<typeof PaperCutout>;
  }
}
