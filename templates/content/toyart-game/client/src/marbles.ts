/**
 * Marbles: the starter's one piece of gameplay. The Level document places marbles (the
 * `prefab.marble` Prefab: a sphere on a pickup sensor with the `marble` Component); the Player
 * collects one by touching it.
 *
 * - Component `marble`: marks an Entity as a collectible marble (plain data, no fields yet).
 * - Resource `marbles`: how many the Player collected and how many the Level holds (the HUD shows it).
 * - Level Script `countMarbles`: runs after the Level's Entities spawn and counts its marbles.
 * - System `collectMarbles`: despawns a touched marble and counts it.
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  defineResource,
  defineSystem,
  type LevelScript,
  type ResourceData,
} from "@toyart/engine";

/** A collectible marble: put it on a sensor collider on layer `pickup`, in a Level document. */
export const Marble = defineComponent("marble", {
  doc: "A collectible marble on a sensor collider (layer pickup). The Player collects it by touch.",
  fields: {},
});

/** Resource "marbles": the Player's progress in the current Level. */
export const Marbles = defineResource("marbles", {
  doc: "Marbles collected in the current Level and how many it holds.",
  create: (): { collected: number; total: number } => ({ collected: 0, total: 0 }),
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    marble: ComponentData<typeof Marble>;
  }
  interface ResourceTypes {
    marbles: ResourceData<typeof Marbles>;
  }
}

/** Level Script: resets the count and counts the marbles the Level document placed. */
export const countMarbles: LevelScript = (world) => {
  const marbles = world.resource("marbles");
  marbles.collected = 0;
  marbles.total = world.query({ with: ["marble"] }).entities.length;
};

/**
 * postTick, after physics wrote back: a `triggerEntered` of a `marble` by an Entity with
 * `playerInput` (the Player's Character) despawns the marble and counts it.
 */
export const collectMarbles = defineSystem({
  doc: "The Player touching a marble collects it: despawn it and count it in the marbles Resource.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      const marble = world.get(hit.trigger);
      if (marble?.marble === undefined) continue;
      if (world.get(hit.other)?.playerInput === undefined) continue;
      world.despawn(marble);
      world.resource("marbles").collected += 1;
    }
  },
});
