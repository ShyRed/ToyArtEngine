/**
 * Feel Component `lean` (ANI-03, M03 contract §10.2). Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Leans into horizontal movement and back on skids. */
export const Lean = defineComponent("lean", {
  doc: "Leans into horizontal movement and back on skids (ANI-03).",
  visual: true,
  fields: {
    maxDeg: field.number({ default: 0, unit: "deg", doc: "0 = profile lean.runDeg." }),
    angleDeg: field.vec2({ unit: "deg" }), // state: ground tilt, deg about world X (x) and Z (y)
    velocityDeg: field.vec2({ unit: "deg/s" }), // state
    lastPosition: field.vec3({ unit: "m" }), // state
    lastVelocity: field.vec3({ unit: "m/s" }), // state
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    lean: ComponentData<typeof Lean>;
  }
}
