/**
 * The demo's Game Components: Gear, GearGate, FallRespawn (M02 contract §11.3, M04 §14.7) and, since
 * M22 (§17), WindupKey, the final pickup of the windowsill. The wind-up mouse's Component lives with
 * its Systems in `src/enemies/`.
 *
 * Components are plain data. The Systems in `src/systems/` give them behaviour, and the Level and
 * Prefab documents in `content/` place them.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/engine";

/** A collectible gear: put it on a sensor collider on layer `pickup`, in a Level document. */
export const Gear = defineComponent("gear", {
  doc:
    "A collectible gear on a sensor collider (layer pickup). Its Stable ID (the Level entry id) must be unique across the demo's Levels: progress remembers gears by it.",
  fields: {
    collected: field.boolean({
      doc:
        "Set in the Tick the Player Character touches it, so a second touch in that Tick counts once.",
    }),
  },
});

/** Keeps a `levelPortal` shut until the Player has collected enough gears. */
export const GearGate = defineComponent("gearGate", {
  doc:
    "Opens the levelPortal on the same Entity once the Player has collected gearsNeeded gears in total (all Levels); shut before that.",
  fields: {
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

/** The lost wind-up key: the last pickup of the demo, which ends it with "Thanks for playing". */
export const WindupKey = defineComponent("windupKey", {
  doc:
    "The lost wind-up key on a sensor collider (layer pickup): a Player Character touching it finds it (progress.windupKeyFound) and the HUD thanks the Player for playing.",
  fields: {
    found: field.boolean({
      doc: "Set in the Tick a Player Character touches it, so a second touch counts once.",
    }),
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    gear: ComponentData<typeof Gear>;
    windupKey: ComponentData<typeof WindupKey>;
    gearGate: ComponentData<typeof GearGate>;
    fallRespawn: ComponentData<typeof FallRespawn>;
  }
}
