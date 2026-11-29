/**
 * Feel Component `squash` (ANI-02, M03 contract §10.2). Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Volume-preserving squash and stretch triggered by squash(). */
export const Squash = defineComponent("squash", {
  doc: "Volume-preserving squash and stretch triggered by squash() (ANI-02).",
  visual: true,
  fields: {
    kind: field.enum(["none", "land", "jump", "anticipate", "impact", "pickup"], {
      default: "none",
      runtime: true,
      doc: "State: the kind of the running trigger, written by squash().",
    }),
    startTick: field.tick({ doc: "State: Tick the running trigger started; -1 = never." }),
    intensity: field.number({
      default: 1,
      min: 0,
      max: 1,
      runtime: true,
      doc: "State: intensity of the running trigger, written by squash().",
    }),
    /** Per-Entity multiplier on the profile amounts (bigger toys squash less: 0.5). */
    amount: field.number({ default: 1, min: 0, max: 2 }),
    /** Velocity-driven airborne stretch (squash.airborne); false for props that never jump. */
    airborne: field.boolean({ default: true }),
    lastY: field.number({
      unit: "m",
      runtime: true,
      doc: "State: last Tick's transform.position.y.",
    }),
    airStretch: field.number({
      default: 1,
      runtime: true,
      doc: "State: current airborne stretch (spring).",
    }),
    airVelocity: field.number({ runtime: true, doc: "State: airborne stretch spring velocity." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    squash: ComponentData<typeof Squash>;
  }
}
