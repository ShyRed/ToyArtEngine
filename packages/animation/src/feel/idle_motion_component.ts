/**
 * Feel Component `idleMotion` (STY-10 idle, M03 contract §10.2). Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Breathing, sway, bob, collectible spin and hazard pulse for idle props and characters. */
export const IdleMotion = defineComponent("idleMotion", {
  doc:
    "Breathing, sway, bob, collectible spin and hazard pulse for idle props and characters (STY-10 idle).",
  visual: true,
  fields: {
    breath: field.boolean({ default: true }),
    sway: field.boolean({ default: false }),
    bob: field.boolean({ default: false }),
    /** Linear spin at idle.spinDegPerS about spinAxis (collectibles, principles.md §3.5). */
    spin: field.boolean({ default: false }),
    spinAxis: field.enum(["y", "x", "z"], { default: "y" }),
    /** Uniform scale pulse idle.pulseAmount at idle.pulseHz (hazards). */
    pulse: field.boolean({ default: false }),
    /** -1 = from a hash of the Entity id (principles.md §9.4). */
    phase: field.number({ default: -1 }),
    spinDeg: field.number({
      unit: "deg",
      runtime: true,
      doc:
        "State: current spin angle about spinAxis, accumulated per Tick (so a motionScale fade never jumps).",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    idleMotion: ComponentData<typeof IdleMotion>;
  }
}
