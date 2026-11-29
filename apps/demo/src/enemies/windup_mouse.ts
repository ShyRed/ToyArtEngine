/**
 * Component `windupMouse` (M04 §14.7): the demo's first toy enemy, a wind-up mouse that rolls back
 * and forth between two points. "Every hit is a bonk": touching it knocks the Player back, nothing
 * is lost.
 *
 * The mouse is a Character Controller (`prefab.windup-mouse`), so it walks over the same floors as
 * the Player and falls like it. Two Systems give it behaviour:
 *
 * - `demo.mousePatrol` (`mouse_patrol.ts`) steers it between `from` and `to`;
 * - `demo.mouseBonk` (`mouse_bonk.ts`) bonks the Player that comes too close.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/engine";

/** A wind-up mouse patrolling between `from` and `to`; needs a `characterController`. */
export const WindupMouse = defineComponent("windupMouse", {
  doc:
    "A wind-up mouse that rolls between from and to (pausing at each end) and bonks the Player on contact. Needs a characterController.",
  fields: {
    from: field.vec3({ unit: "m", doc: "One end of the patrol (World Position, capsule center)." }),
    to: field.vec3({ unit: "m", doc: "The other end; the mouse starts toward it." }),
    speed: field.number({ default: 2.5, min: 0, unit: "m/s", doc: "Rolling speed." }),
    pauseS: field.number({
      default: 0.6,
      min: 0,
      unit: "s",
      doc: "Pause at each end before turning around.",
    }),
    returning: field.boolean({
      runtime: true,
      doc: "State: true while it rolls back toward `from`, false while it rolls toward `to`.",
    }),
    pauseEndTick: field.tick({ doc: "State: the Tick its pause at an end is over (-1 = none)." }),
    bonkCooldownTick: field.tick({
      doc: "State: the Tick from which it can bonk again (-1 = any time).",
    }),
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    windupMouse: ComponentData<typeof WindupMouse>;
  }
}
