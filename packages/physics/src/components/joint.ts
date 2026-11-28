/**
 * The `joint` Component (PHY-15; M02 contract §6.3): one impulse joint from this body to `other`
 * (or to the world). Degrees are converted to radians at the Rapier call.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Connects this body to `other` (null: to the world at `otherAnchor`). */
export const Joint = defineComponent("joint", {
  doc:
    "Connects this body to `other` (null: to the world at `otherAnchor`). One joint per Entity; chains use one per link.",
  fields: {
    kind: field.enum(["fixed", "revolute", "prismatic", "spherical"]),
    other: field.entity(),
    anchor: field.vec3({ unit: "m", doc: "In this body's local space." }),
    otherAnchor: field.vec3({
      unit: "m",
      doc: "In other's local space, or a World Position when other is null.",
    }),
    axis: field.vec3({
      default: { x: 0, y: 1, z: 0 },
      doc: "revolute: hinge axis; prismatic: slide axis (this body's local space).",
    }),
    limits: field.object({
      enabled: field.boolean(),
      min: field.number({ default: -45, doc: "deg (revolute) or m (prismatic)." }),
      max: field.number({ default: 45 }),
    }),
    motor: field.object({
      mode: field.enum(["off", "velocity", "position"]),
      target: field.number({ doc: "position mode: deg (revolute) or m (prismatic)." }),
      velocity: field.number({ doc: "velocity mode: deg/s or m/s." }),
      stiffness: field.number({ default: 500, min: 0 }),
      damping: field.number({ default: 50, min: 0 }),
      maxForce: field.number({ default: 1000, min: 0, unit: "N" }),
    }),
    contactsEnabled: field.boolean({ doc: "Let the two jointed bodies collide." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    joint: ComponentData<typeof Joint>;
  }
}
