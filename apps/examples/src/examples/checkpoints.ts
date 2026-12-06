/**
 * Example "checkpoints" (GPK-03): a side-scrolling strip with two flags over a jam pit. Touching a
 * flag (a sensor with `checkpoint`) makes it the Player Character's respawn point (`respawner`);
 * falling into the jam kills the Character, and the kit fades the screen out, moves it to the last
 * flag and fades back in, with its `health` restored.
 *
 * The jam is the example's own rule, {@link jamKills}: it calls the kit's `applyDamage`, so the
 * kit's respawn (on `died`) does the rest.
 *
 * @module
 */

import { defineLevel, definePlugin, defineSystem, type SpawnData, type Vec3 } from "@toyart/engine";
import { applyDamage } from "@toyart/engine/kit";
import { defineExample } from "../define_example.ts";
import { block, spawnPlayer } from "../example_scene.ts";

/** Where the Player Character starts (left end of the strip). */
export const START: Vec3 = { x: -8, y: 0.5, z: 0 };

/** A checkpoint flag: a pole, a pennant and a sensor box around them. */
function flag(name: string, x: number, order: number): SpawnData[] {
  return [
    block(`${name}Pole`, { x, y: 1, z: -0.6 }, { x: 0.12, y: 2, z: 0.12 }, "dark-wood"),
    {
      name: { value: name },
      transform: { position: { x, y: 1, z: 0 } },
      mesh: { shape: "box", size: { x: 0.6, y: 0.4, z: 0.04 }, color: "coral", family: "paper" },
      collider: {
        shape: { kind: "box", size: { x: 1, y: 2, z: 2 } },
        sensor: true,
        layer: "trigger",
      },
      checkpoint: { order, respawnOffset: { x: 0, y: 0.5, z: 0 } },
    },
  ];
}

/** The example's hazard: a respawner entering the jam sensor dies. */
const jamKills = defineSystem({
  doc: "A Character entering the jam takes damage beyond its health (the kit respawns it).",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      if (world.get(hit.trigger)?.name?.value !== "jam") continue;
      applyDamage(world, hit.other, { amount: 99, kind: "jam", ignoreInvulnerable: true });
    }
  },
});

/** The example: two checkpoints, a jam pit between them and one at the end. */
export const checkpointsExample = defineExample({
  name: "checkpoints",
  titleKey: "examples.checkpoints",
  doc: "Run right, touch the flags, then jump into the jam: you come back at the last flag.",
  plugins: [
    definePlugin({
      name: "checkpointsExample",
      doc: "Checkpoints example: the jam pit kills Characters.",
      systems: { jam: jamKills },
    }),
  ],
  level: defineLevel({
    name: "checkpoints",
    perspective: "sideScroller",
    entities: [
      block("groundLeft", { x: -6, y: -0.5, z: 0 }, { x: 8, y: 1, z: 3 }, "felt-grass", "felt"),
      block("groundRight", { x: 7, y: -0.5, z: 0 }, { x: 10, y: 1, z: 3 }, "felt-grass", "felt"),
      block("pitFloor", { x: 0.5, y: -2.5, z: 0 }, { x: 5, y: 1, z: 3 }, "dark-wood"),
      {
        name: { value: "jam" },
        transform: { position: { x: 0.5, y: -1.5, z: 0 } },
        mesh: { shape: "box", size: { x: 5, y: 1, z: 3 }, color: "tomato", family: "clay" },
        collider: {
          shape: { kind: "box", size: { x: 5, y: 1, z: 3 } },
          sensor: true,
          layer: "trigger",
        },
      },
      ...flag("checkpointA", -4, 1),
      ...flag("checkpointB", 6, 2),
    ],
    setup(world) {
      spawnPlayer(world, {
        position: START,
        mode: "platformer",
        extra: { health: { max: 1, current: 1 }, respawner: {} },
      });
    },
  }),
});
