/**
 * Example "npc-steering" (GPK-06): three NPCs whose `npcBrain` is a state machine written as data.
 *
 * - The hen wanders around her home (`wander`, seeded per Entity, so every run walks the same way).
 * - The puppy idles until the Player Character comes within 5 m, then follows it (`seek`) and sits
 *   down again (`idle`) once it is close or the Player is more than 8 m away.
 * - The mouse flees while the Player is within 3 m and walks back home (`arrive`) after 2 s.
 *
 * NPCs without a Character Controller move their transform; with one, steering writes
 * `characterIntent.move` instead. The pure steering functions (`seek`, `flee`, `arrive`, `wander`)
 * are exported from `@toyart/engine/kit` for Games that drive NPCs themselves.
 *
 * @module
 */

import { defineLevel, type SpawnData, type Vec3 } from "@toyart/engine";
import { defineExample } from "../define_example.ts";
import { ground, npcState, spawnPlayer, transition } from "../example_scene.ts";

/** Where each NPC starts. */
export const NPC_HOMES = {
  hen: { x: -5, y: 0.3, z: -3 },
  puppy: { x: 0, y: 0.35, z: -4 },
  mouse: { x: 5, y: 0.2, z: -3 },
} as const satisfies Record<string, Vec3>;

/** A drawn NPC body (no collider) named `name` at its home. */
function body(name: keyof typeof NPC_HOMES, size: Vec3, color: string): SpawnData {
  return {
    name: { value: name },
    transform: { position: { ...NPC_HOMES[name] } },
    mesh: { shape: "roundedBox", size, cornerRadius: 0.1, color, family: "felt" },
    squash: {},
  };
}

/** The example: a wandering hen, a following puppy and a fleeing mouse. */
export const npcSteeringExample = defineExample({
  name: "npc-steering",
  titleKey: "examples.npc-steering",
  doc: "Walk toward the puppy (it follows you) and the mouse (it runs away); the hen wanders.",
  plugins: [],
  level: defineLevel({
    name: "npcSteering",
    perspective: "topDown",
    entities: [
      ground(24, 18),
      {
        ...body("hen", { x: 0.5, y: 0.6, z: 0.6 }, "cream"),
        npcBrain: {
          initial: "peck",
          states: [npcState("peck", "wander", { target: "home", speed: 0.35 })],
        },
      },
      {
        ...body("puppy", { x: 0.6, y: 0.7, z: 0.9 }, "light-wood"),
        npcBrain: {
          initial: "sit",
          states: [
            npcState("sit", "idle", { transitions: [transition("follow", "playerWithin", 5)] }),
            npcState("follow", "seek", {
              target: "nearestPlayer",
              speed: 0.8,
              // Checked in order, first match wins.
              transitions: [
                transition("sit", "playerWithin", 1.2),
                transition("sit", "playerBeyond", 8),
              ],
            }),
          ],
        },
      },
      {
        ...body("mouse", { x: 0.35, y: 0.4, z: 0.6 }, "pebble-blue-gray"),
        npcBrain: {
          initial: "home",
          states: [
            npcState("home", "arrive", {
              target: "home",
              speed: 0.5,
              transitions: [transition("run", "playerWithin", 3)],
            }),
            npcState("run", "flee", {
              target: "nearestPlayer",
              speed: 1,
              transitions: [transition("home", "afterSeconds", 2)],
            }),
          ],
        },
      },
    ],
    setup(world) {
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 5 } });
    },
  }),
});
