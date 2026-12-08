/**
 * Render Component `shaftCard` (REN-34; M21 contract §6.3): an additive light shaft placed by a
 * Level or Recipe, drawn at `low` and `medium` and faded out at `high` and above (where the
 * god-ray stage draws the shafts). Visual; headless Games keep the Entity and draw nothing.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** An additive light shaft placed by a Level or Recipe; drawn at `low` and `medium`, faded out at `high`+. */
export const ShaftCard = defineComponent("shaftCard", {
  doc:
    "An additive light shaft placed by a Level or Recipe; drawn at low and medium, faded out at high and above.",
  visual: true,
  fields: {
    size: field.vec2({ default: { x: 2, y: 8 }, unit: "m" }),
    strength: field.number({
      default: 1,
      min: 0,
      max: 2,
      doc: "Multiplies shafts.strength; colour comes from shafts.color.",
    }),
    alignToLight: field.boolean({
      default: true,
      doc: "Follow the key light direction (true) or keep the transform's rotation (false).",
    }),
    seed: field.integer({ default: 1, doc: "Mote placement." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    shaftCard: ComponentData<typeof ShaftCard>;
  }
}
