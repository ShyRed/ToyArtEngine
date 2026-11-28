/**
 * Feel Component `jiggle` (ANI-03, M03 contract §10.2). Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Spring wobble of the vertical scale driven by vertical acceleration. */
export const Jiggle = defineComponent("jiggle", {
  doc: "Spring wobble of the vertical scale driven by vertical acceleration (ANI-03).",
  visual: true,
  fields: {
    amount: field.number({ default: 0.06, min: 0, max: 0.3 }),
    spring: field.enum(["bouncy", "snappy", "soft"], { default: "bouncy" }),
    value: field.number({ runtime: true, doc: "State: current wobble of the vertical scale." }),
    velocity: field.number({ runtime: true, doc: "State: wobble spring velocity." }),
    lastVelocityY: field.number({ runtime: true, doc: "State: last Tick's vertical velocity." }),
    lastY: field.number({
      unit: "m",
      runtime: true,
      doc: "State: last Tick's transform.position.y (vertical velocity from deltas).",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    jiggle: ComponentData<typeof Jiggle>;
  }
}
