/**
 * The sandbox's physics-Level Components and the `sandboxProgress` Resource (M02 contract §11.1):
 * gears to collect, the toy-bin bumper, the goal flag, the park's pond and the respawn point.
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  defineResource,
  field,
  type ResourceData,
} from "@toyart/engine";

/**
 * A collectible gear on a sensor collider (layer `pickup`). Same schema as the M02 contract's
 * §14.2 example (and the demo game's gear), so both apps can augment `ComponentTypes.gear`.
 */
export const Gear = defineComponent("gear", {
  doc:
    "A collectible gear on a sensor collider (layer pickup). A Player Character touching it collects it.",
  fields: {
    collected: field.boolean({
      doc: "Set when a Player collects it; the gear is despawned in the same Tick.",
    }),
  },
});

/**
 * A pad on a sensor collider that pushes everything around `center` away when a Player Character
 * steps on it.
 */
export const Bumper = defineComponent("bumper", {
  doc: "A pad on a sensor collider: a Player Character touching it calls explode() at center.",
  fields: {
    center: field.vec3({ unit: "m", doc: "World Position of the explosion." }),
    radius: field.number({ default: 6, min: 0.1, unit: "m" }),
    impulse: field.number({ default: 4, min: 0, unit: "N*s" }),
  },
});

/** The Level's goal: a sensor collider that marks the end of the course. */
export const Goal = defineComponent("goal", {
  doc: "On a sensor collider: a Player Character touching it has reached the end of the Level.",
  fields: {},
});

/** A pond on a sensor collider: a Player Character wading in buzzes the gamepad. */
export const Pond = defineComponent("pond", {
  doc: "On a sensor collider: a Player Character entering it gets a short haptic buzz.",
  fields: {},
});

/**
 * Where a Player Character respawns after falling out of the Level. The demo game teaches the same
 * mechanic as `fallRespawn { point, belowY }` (`apps/demo/src/components.ts`); the sandbox keeps
 * the M02 contract's `respawn { position, belowY }` (§11.1) because its Input Recordings' State
 * Hashes include Component names and fields. Copy the demo's version into a Game.
 */
export const Respawn = defineComponent("respawn", {
  doc: "A Player Character below belowY is teleported back to position (sandboxPhysics.respawn).",
  fields: {
    position: field.vec3({ unit: "m", doc: "World Position to respawn at." }),
    belowY: field.number({
      default: -10,
      unit: "m",
      doc: "Respawn when transform.position.y drops below this.",
    }),
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    respawn: ComponentData<typeof Respawn>;
    gear: ComponentData<typeof Gear>;
    bumper: ComponentData<typeof Bumper>;
    goal: ComponentData<typeof Goal>;
    pond: ComponentData<typeof Pond>;
  }
}

/** Resource "sandboxProgress": what the Player did in the physics Levels (HUD-free; read by tests). */
export const SandboxProgress = defineResource("sandboxProgress", {
  doc: "Gears collected, bumper presses, pond visits and whether the goal was reached.",
  create: () => ({ gears: 0, bumps: 0, splashes: 0, goalReached: false }),
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    sandboxProgress: ResourceData<typeof SandboxProgress>;
  }
}
