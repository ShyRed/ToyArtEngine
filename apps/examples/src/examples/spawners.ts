/**
 * Example "spawners" (GPK-13): two Spawners of the beetle Prefab (`content/prefabs/beetle.prefab.json`).
 *
 * - The nest keeps 3 beetles alive on its three points (round-robin); a beetle that is gone is
 *   replaced 2 s later (`maxAlive`, `respawnS`).
 * - The hive spawns two Waves (2 beetles, then 4) in a seeded area, but only while Signal `hive`
 *   is on: the switch next to it turns it on (`signal`). The next Wave starts `delayS` after every
 *   beetle of the current one is gone.
 *
 * The broom is the example's own rule ({@link sweepBeetles}): interacting with it despawns every
 * spawned beetle (`spawnedBy`), which frees the Spawner slots. Offline the kit spawns the Prefabs;
 * online the server runs the same schedule from the Level content.
 *
 * @module
 */

import { defineLevel, definePlugin, defineSystem } from "@toyart/engine";
import { defineExample } from "../define_example.ts";
import { block, ground, spawnPlayer } from "../example_scene.ts";

/** Despawns every Spawner-made Entity when the broom is used. */
const sweepBeetles = defineSystem({
  doc: "Interacting with the broom despawns every spawned beetle.",
  phase: "postTick",
  after: ["kitInteraction.focus"],
  reads: ["interacted"],
  queries: { spawned: { with: ["spawnedBy"] } },
  run(world, { events, queries }) {
    let swept = false;
    for (const used of events.read("interacted")) {
      if (used.entity !== null && world.get(used.entity)?.name?.value === "broom") swept = true;
    }
    if (!swept) return;
    for (const beetle of queries.spawned) world.despawn(beetle);
  },
});

/** The example: a nest that keeps 3 beetles, a hive with Waves behind a switch, and a broom. */
export const spawnersExample = defineExample({
  name: "spawners",
  titleKey: "examples.spawners",
  doc: "Use the broom to sweep the beetles away; the nest refills, and the switch starts the hive.",
  plugins: [
    definePlugin({
      name: "spawnersExample",
      doc: "Spawners example: the broom sweeps spawned beetles away.",
      systems: { sweep: sweepBeetles },
    }),
  ],
  level: defineLevel({
    name: "spawners",
    perspective: "topDown",
    entities: [
      ground(20, 16),
      {
        ...block("nest", { x: -5, y: 0.15, z: -2 }, { x: 1.2, y: 0.3, z: 1.2 }, "dark-wood"),
        spawner: {
          prefab: "prefab.beetle",
          points: [{ x: -1.5, y: 0, z: 0 }, { x: 1.5, y: 0, z: 0 }, { x: 0, y: 0, z: 1.5 }],
          maxAlive: 3,
          respawnS: 2,
        },
      },
      {
        ...block("hive", { x: 5, y: 0.4, z: -3 }, { x: 1, y: 0.8, z: 1 }, "sunflower", "clay"),
        spawner: {
          prefab: "prefab.beetle",
          area: { x: 2.5, y: 0, z: 2 },
          maxAlive: 4,
          waves: [{ count: 2, delayS: 0.5 }, { count: 4, delayS: 1.5 }],
          signal: "hive",
          seed: 7,
        },
      },
      {
        name: { value: "hiveSwitch" },
        transform: { position: { x: 3, y: 0.4, z: 1 } },
        mesh: { shape: "cylinder", size: { x: 0.5, y: 0.8, z: 0.5 }, color: "sky-blue" },
        signalSwitch: { signal: "hive", mode: "toggle" },
        interactable: { rangeM: 1.6, offset: { x: 0, y: 0.8, z: 0 } },
      },
      {
        name: { value: "broom" },
        transform: { position: { x: -1, y: 0.6, z: 2 } },
        mesh: { shape: "cylinder", size: { x: 0.12, y: 1.2, z: 0.12 }, color: "wood" },
        interactable: { rangeM: 1.6, offset: { x: 0, y: 1, z: 0 } },
      },
    ],
    setup(world) {
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 5 } });
    },
  }),
});
