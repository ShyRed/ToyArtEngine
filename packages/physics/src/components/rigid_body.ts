/**
 * The `rigidBody` Component (PHY-02, PHY-08; M02 contract §4.3).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** A simulated body. Needs `transform`; its shape comes from `collider` (none = a massless point body). */
export const RigidBody = defineComponent("rigidBody", {
  doc:
    "A simulated body. Needs `transform`; its shape comes from `collider` (none = a massless point body).",
  fields: {
    kind: field.enum(["dynamic", "kinematicPosition", "kinematicVelocity", "fixed"], {
      doc:
        "dynamic: simulated. kinematicPosition: follows `transform` (written in tick before physics, or by platformPath). kinematicVelocity: moves by `velocity`. fixed: never moves.",
    }),
    mass: field.number({
      default: 0,
      min: 0,
      unit: "kg",
      doc: "0 = from collider density and volume.",
    }),
    linearDamping: field.number({ default: 0, min: 0, unit: "1/s" }),
    angularDamping: field.number({ default: 0.05, min: 0, unit: "1/s" }),
    gravityScale: field.number({
      default: 1,
      doc: "Multiplies PhysicsOptions.gravity (dynamic only).",
    }),
    ccd: field.boolean({
      doc:
        "Continuous collision detection: enable for fast small bodies (> 20 m/s) hitting thin dynamic objects.",
    }),
    canSleep: field.boolean({ default: true }),
    startAsleep: field.boolean({
      doc: "Dynamic bodies created asleep (toy block piles). Read at creation only.",
    }),
    dominance: field.integer({
      default: 0,
      min: -126,
      max: 126,
      doc: "Higher pushes lower without being pushed. 127 is reserved for kinematic kinds.",
    }),
    velocity: field.vec3({
      unit: "m/s",
      doc:
        "dynamic: written back every Tick; write it to set the velocity. kinematicVelocity: the drive velocity.",
    }),
    angularVelocity: field.vec3({
      unit: "deg/s",
      doc: "World axes. Same read/write rules as velocity.",
    }),
    axisLocks: field.enum(["perspective", "none", "custom"], {
      doc:
        "perspective: sideScroller locks Z translation and X/Y rotation, topDown locks X/Z rotation, full3d locks nothing. custom: lockTranslation/lockRotation.",
    }),
    lockTranslation: field.object({ x: field.boolean(), y: field.boolean(), z: field.boolean() }),
    lockRotation: field.object({ x: field.boolean(), y: field.boolean(), z: field.boolean() }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    rigidBody: ComponentData<typeof RigidBody>;
  }
}
