/**
 * Feel Component `followThrough` (ANI-03, M03 contract §10.2). Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Child part (ear, antenna, sign) that lags its parent's acceleration on a spring. */
export const FollowThrough = defineComponent("followThrough", {
  doc: "Child part (ear, antenna, sign) that lags its parent's acceleration on a spring (ANI-03).",
  visual: true,
  fields: {
    spring: field.enum(["bouncy", "snappy", "soft"], { default: "bouncy" }),
    maxDeg: field.number({ default: 25, unit: "deg" }),
    angleDeg: field.vec2({ unit: "deg" }),
    velocityDeg: field.vec2({ unit: "deg/s" }), // state
    lastParentPosition: field.vec3({ unit: "m" }),
    lastParentVelocity: field.vec3({ unit: "m/s" }), // state
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    followThrough: ComponentData<typeof FollowThrough>;
  }
}
