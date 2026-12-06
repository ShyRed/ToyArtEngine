/**
 * Example "platformer-enemies" (GPK-14): two wind-up beetles built only from kit Components.
 *
 * - `patrol` walks between two points around home, turning at walls and (with `turnAtLedges`) at
 *   the edge of its platform; with `chaseRangeM` it runs at a Player Character on its lane.
 * - `stompable`: landing on top bounces the Player Character and defeats the beetle.
 * - `contactDamage`: touching it from the side hurts the Player Character and knocks it back.
 * - `health` decides when it is defeated (offline it is despawned after `defeatDelayS`).
 *
 * Online these enemies are networked with `simulation: "delegated"`: one Player's client simulates
 * them, and the hit is applied by whoever owns the target.
 *
 * @module
 */

import { defineLevel, type SpawnData, type Vec3 } from "@toyart/engine";
import { defineExample } from "../define_example.ts";
import { block, spawnPlayer } from "../example_scene.ts";

/** Where each beetle starts (its patrol `home`). */
export const BEETLE_HOMES = {
  groundBeetle: { x: 2, y: 0.4, z: 0 },
  shelfBeetle: { x: 9, y: 2.4, z: 0 },
} as const satisfies Record<string, Vec3>;

/** A patrolling, stompable beetle that hurts on contact. */
function beetle(name: keyof typeof BEETLE_HOMES, extra: SpawnData = {}): SpawnData {
  return {
    name: { value: name },
    transform: { position: { ...BEETLE_HOMES[name] } },
    mesh: {
      shape: "roundedBox",
      size: { x: 0.8, y: 0.6, z: 0.6 },
      color: "hazard",
      family: "vinyl",
    },
    characterController: {
      movement: { mode: "platformer" },
      layer: "npc",
      radius: 0.3,
      height: 0.8,
    },
    patrol: { pointA: { x: -2, y: 0, z: 0 }, pointB: { x: 2, y: 0, z: 0 }, speed: 0.3 },
    stompable: { bounceSpeed: 9 },
    contactDamage: { amount: 1, knockbackSpeed: 6 },
    health: { max: 1, current: 1, defeatDelayS: 0.3 },
    squash: {},
    ...extra,
  };
}

/** The example: a ground beetle and a shelf beetle that turns at the ledges and chases. */
export const platformerEnemiesExample = defineExample({
  name: "platformer-enemies",
  titleKey: "examples.platformer-enemies",
  doc: "Jump on a beetle to defeat it; touching one from the side hurts.",
  plugins: [],
  level: defineLevel({
    name: "platformerEnemies",
    perspective: "sideScroller",
    entities: [
      block("ground", { x: 4, y: -0.5, z: 0 }, { x: 24, y: 1, z: 3 }, "felt-grass", "felt"),
      block("wallLeft", { x: -7.5, y: 1, z: 0 }, { x: 1, y: 2, z: 3 }),
      block("shelf", { x: 9, y: 1.75, z: 0 }, { x: 4, y: 0.5, z: 3 }, "wood"),
      beetle("groundBeetle"),
      // Wider points than the shelf: the ledges turn it first. It runs at a Player within 3 m.
      beetle("shelfBeetle", {
        patrol: {
          pointA: { x: -4, y: 0, z: 0 },
          pointB: { x: 4, y: 0, z: 0 },
          speed: 0.25,
          chaseRangeM: 3,
        },
      }),
    ],
    setup(world) {
      spawnPlayer(world, {
        position: { x: -5, y: 0.5, z: 0 },
        mode: "platformer",
        extra: { health: { max: 3, current: 3 }, respawner: {} },
      });
    },
  }),
});
