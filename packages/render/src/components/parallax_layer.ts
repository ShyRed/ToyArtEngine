/**
 * Render Component `parallaxLayer` (REN-21, M03 contract §9.2). Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Side-scroller depth layer L0..L5 with the atmospheric look of style.parallax. */
export const ParallaxLayer = defineComponent("parallaxLayer", {
  doc:
    "Side-scroller depth layer L0..L5 (storybook.md): atmospheric tint, lightness and contrast from style.parallax.",
  visual: true,
  fields: { layer: field.integer({ default: 2, min: 0, max: 5 }) },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    parallaxLayer: ComponentData<typeof ParallaxLayer>;
  }
}
