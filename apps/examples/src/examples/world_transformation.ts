/**
 * Example "world-transformation" (STY-06): ring the bell and the garden blooms. The World
 * Transformation is a Data Document, `content/transformations/bloom.transformation.json`, with two
 * timed stages: at 0 s a 3 s Style Transition to Storybook, a sparkle sound and a confetti burst;
 * at 1.5 s three Component patches remove `hidden` from the flowers (found by Stable ID).
 *
 * Offline `transformations.play(id)` runs it from Tick time and sets its world Flag
 * (`gardenBloomed`), so it plays once. Online a Rule Handler starts it with
 * `Room.Transformations.Start(id)`, every member starts it in the same server Tick, and a Player
 * who joins later sees the bloomed garden at once.
 *
 * @module
 */

import { defineLevel, definePlugin, defineSystem, type SpawnData } from "@toyart/engine";
import { defineExample } from "../define_example.ts";
import { block, ground, spawnPlayer } from "../example_scene.ts";

/** The transformation the bell plays. */
export const BLOOM = "transformation.bloom";

/** Ringing the bell plays the bloom (once: its Flag records that it happened). */
const ringBell = defineSystem({
  doc: "Interacting with the bell plays the bloom World Transformation.",
  phase: "postTick",
  after: ["kitInteraction.focus"],
  reads: ["interacted"],
  run(world, { events, log }) {
    for (const used of events.read("interacted")) {
      if (used.entity === null || world.get(used.entity)?.name?.value !== "bell") continue;
      const transformations = world.resource("transformations");
      if (transformations.applied(BLOOM)) continue;
      transformations.play(BLOOM).catch((error) => log.error(error));
    }
  },
});

/** A flower hidden until the bloom patches it visible. Its Stable ID is what the patch names. */
function flower(index: number, x: number, z: number): SpawnData {
  return {
    uid: { value: `flower-${index}` },
    name: { value: `flower${index}` },
    transform: { position: { x, y: 0.35, z } },
    mesh: { shape: "sphere", size: { x: 0.5, y: 0.5, z: 0.5 }, color: "bubblegum", family: "felt" },
    hidden: {},
  };
}

/** The example: a bell and three hidden flowers. */
export const worldTransformationExample = defineExample({
  name: "world-transformation",
  titleKey: "examples.world-transformation",
  doc: "Ring the bell (interact): the look turns to Storybook and flowers bloom.",
  plugins: [
    definePlugin({
      name: "worldTransformationExample",
      doc: "World Transformation example: the bell plays the bloom.",
      systems: { ringBell },
    }),
  ],
  level: defineLevel({
    name: "worldTransformation",
    perspective: "topDown",
    style: "diorama",
    entities: [
      ground(16, 12),
      block("bellPost", { x: 0, y: 0.8, z: -1 }, { x: 0.25, y: 1.6, z: 0.25 }, "dark-wood"),
      {
        name: { value: "bell" },
        transform: { position: { x: 0, y: 1.8, z: -1 } },
        mesh: { shape: "cone", size: { x: 0.6, y: 0.6, z: 0.6 }, color: "sunflower" },
        interactable: { rangeM: 2, offset: { x: 0, y: 0.6, z: 0 } },
      },
      flower(1, -3, 1),
      flower(2, 2.5, 2),
      flower(3, 3.5, -2),
    ],
    setup(world) {
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 3 } });
    },
  }),
});
