/**
 * Example "collectibles" (GPK-02, GPK-12): a ring of coins with a magnet (they fly to the Player
 * Character within 2 m) and one big gem that comes back 3 s after it is picked up. Offline the kit
 * despawns or hides the item, adds it to the local tally (`kitItems.count("coin")`) and emits
 * `itemCollected`; online, on a networked Entity, the same touch asks the server with the `PickUp`
 * Game Action and the tally is the Player's inventory.
 *
 * No example code is needed: `collectible` is plain data the kit's Systems read.
 *
 * @module
 */

import { defineLevel, type SpawnData } from "@toyart/engine";
import { defineExample } from "../define_example.ts";
import { ground, spawnPlayer } from "../example_scene.ts";

/** How many coins the ring holds. */
export const COIN_COUNT = 8;
/** Radius of the coin ring (m). */
export const RING_RADIUS_M = 4;

/** A coin on the ring at `index`. */
function coin(index: number): SpawnData {
  const angle = (index / COIN_COUNT) * Math.PI * 2;
  return {
    name: { value: `coin${index}` },
    transform: {
      position: { x: Math.cos(angle) * RING_RADIUS_M, y: 0.5, z: Math.sin(angle) * RING_RADIUS_M },
    },
    mesh: { shape: "torus", size: { x: 0.5, y: 0.15, z: 0.5 }, color: "collectible" },
    idleMotion: { spin: true, bob: true, spinAxis: "y" },
    collectible: { item: "coin", magnetRadiusM: 2 },
  };
}

/** The example: a ring of magnetic coins and a gem that respawns. */
export const collectiblesExample = defineExample({
  name: "collectibles",
  titleKey: "examples.collectibles",
  doc: "Walk through the ring of coins (they fly to you) and pick up the gem in the middle.",
  plugins: [],
  level: defineLevel({
    name: "collectibles",
    perspective: "topDown",
    entities: [
      ground(16, 16),
      ...Array.from({ length: COIN_COUNT }, (_, index) => coin(index)),
      {
        name: { value: "gem" },
        transform: { position: { x: 0, y: 0.6, z: 0 } },
        mesh: { shape: "sphere", size: { x: 0.6, y: 0.6, z: 0.6 }, color: "bubblegum" },
        idleMotion: { bob: true },
        // No magnet; it comes back 3 s after a pickup with a sparkle instead of the coin burst.
        collectible: { item: "gem", magnetRadiusM: 0, respawnS: 3, vfx: "sparkle" },
      },
    ],
    setup(world) {
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 6 } });
    },
  }),
});
