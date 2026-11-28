/**
 * The demo's Game Components: Gear, Portal and FallRespawn (M02 contract §11.3).
 *
 * Components are plain data. The Systems in `src/systems/` give them behaviour, and the Levels in
 * `src/levels/` place them.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/engine";

/** A collectible gear: put it on a sensor collider on layer `pickup`, with a unique `name`. */
export const Gear = defineComponent("gear", {
  doc:
    "A collectible gear on a sensor collider (layer pickup). Its name must be unique across the demo: progress remembers gears by name.",
  fields: {
    collected: field.boolean({
      doc:
        "Set in the Tick the Player Character touches it, so a second touch in that Tick counts once.",
    }),
  },
});

/** A doorway to another Level: put it on a sensor collider on layer `trigger`. */
export const Portal = defineComponent("portal", {
  doc:
    "Switches to another Level when the Player Character enters its sensor collider (layer trigger) with enough gears.",
  fields: {
    target: field.string({ maxLength: 64, doc: "A key of demoLevels." }),
    gearsNeeded: field.integer({
      min: 0,
      doc: "Gears the Player must have collected in total (all Levels) to pass.",
    }),
  },
});

/** Puts a Player Character that fell off the Level back at a safe point. */
export const FallRespawn = defineComponent("fallRespawn", {
  doc: "Teleports the Entity back to `point` when it falls below `belowY` (gaps between books).",
  fields: {
    point: field.vec3({ unit: "m", doc: "World Position to respawn at (capsule center)." }),
    belowY: field.number({ default: -6, unit: "m", doc: "Respawn when position.y drops below." }),
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    gear: ComponentData<typeof Gear>;
    portal: ComponentData<typeof Portal>;
    fallRespawn: ComponentData<typeof FallRespawn>;
  }
}
