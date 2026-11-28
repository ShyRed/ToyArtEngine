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
    angleDeg: field.vec2({ unit: "deg", runtime: true, doc: "State: current lag angle." }),
    velocityDeg: field.vec2({ unit: "deg/s", runtime: true, doc: "State: lag spring velocity." }),
    lastParentPosition: field.vec3({
      unit: "m",
      runtime: true,
      doc: "State: the parent's position last Tick.",
    }),
    lastParentVelocity: field.vec3({
      unit: "m/s",
      runtime: true,
      doc: "State: the parent's velocity last Tick.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    followThrough: ComponentData<typeof FollowThrough>;
  }
}
