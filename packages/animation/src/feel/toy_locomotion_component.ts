/**
 * Feel Component `toyLocomotion` (ANI-09, M03 contract §10.2). Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Procedural hop-walk, waddle or roll for rigid toys without skeletons. */
export const ToyLocomotion = defineComponent("toyLocomotion", {
  doc: "Procedural hop-walk, waddle or roll for rigid toys without skeletons (ANI-09).",
  visual: true,
  fields: {
    style: field.enum(["hop", "waddle", "roll"], { default: "hop" }),
    stepHz: field.number({ default: 0, unit: "1/s", doc: "0 = profile locomotion.stepHz." }),
    amount: field.number({ default: 1, min: 0, max: 2 }),
    radius: field.number({ default: 0.5, unit: "m", doc: "roll only." }),
    phase: field.number({ runtime: true, doc: "State: step cycle phase." }),
    lastPosition: field.vec3({ unit: "m", runtime: true, doc: "State: last Tick's position." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    toyLocomotion: ComponentData<typeof ToyLocomotion>;
  }
}
