/**
 * Example "interactables" (GPK-01): walk up to the lamp or the chest; the nearest one in range
 * shows a prompt with the `interact` Glyph, and pressing it emits `interacted`. The lamp toggles
 * its light every time; the chest is `once: true`, so it opens one time and its prompt goes away.
 *
 * The kit only reports the interaction: what it does is the Game's own System, here
 * {@link useInteractables}, which reads `interacted` and changes the lamp's and the chest's mesh.
 *
 * @module
 */

import { defineLevel, definePlugin, defineSystem } from "@toyart/engine";
import { defineExample } from "../define_example.ts";
import { block, ground, spawnPlayer } from "../example_scene.ts";

/** The lamp's mesh colour when off and on. */
export const LAMP_COLORS = { off: "cream", on: "sunflower" } as const;

/** The Game's reaction to `interacted`: toggle the lamp, open the chest. */
const useInteractables = defineSystem({
  doc: "Toggles the lamp and opens the chest when a Player interacts with them.",
  phase: "postTick",
  after: ["kitInteraction.focus"],
  reads: ["interacted"],
  run(world, { events }) {
    for (const used of events.read("interacted")) {
      const entity = used.entity === null ? undefined : world.get(used.entity);
      if (entity?.mesh === undefined) continue;
      if (entity.name?.value === "lamp") {
        entity.mesh.color = entity.mesh.color === LAMP_COLORS.on ? LAMP_COLORS.off : LAMP_COLORS.on;
      } else if (entity.name?.value === "chestLid") {
        entity.transform!.position.y += 0.35; // the lid pops up
        entity.mesh.color = "collectible";
      }
    }
  },
});

/** The example: a lamp and a chest to interact with. */
export const interactablesExample = defineExample({
  name: "interactables",
  titleKey: "examples.interactables",
  doc: "Walk to the lamp or the chest and press the interact Action (E, gamepad West).",
  plugins: [
    definePlugin({
      name: "interactablesExample",
      doc: "Interactables example: the lamp and the chest react to interacted.",
      systems: { use: useInteractables },
    }),
  ],
  level: defineLevel({
    name: "interactables",
    perspective: "topDown",
    entities: [
      ground(16, 12),
      block("lampPost", { x: -2.5, y: 0.6, z: 0 }, { x: 0.3, y: 1.2, z: 0.3 }, "dark-wood"),
      {
        name: { value: "lamp" },
        transform: { position: { x: -2.5, y: 1.4, z: 0 } },
        mesh: { shape: "sphere", size: { x: 0.5, y: 0.5, z: 0.5 }, color: LAMP_COLORS.off },
        // The prompt verb is a String Table key (an engine one here; a Game may name its own).
        interactable: {
          promptKey: "engine.kit.prompt.interact",
          rangeM: 1.8,
          offset: { x: 0, y: 0.6, z: 0 },
        },
      },
      block("chest", { x: 2.5, y: 0.35, z: 0 }, { x: 1, y: 0.7, z: 0.7 }, "wood"),
      {
        name: { value: "chestLid" },
        transform: { position: { x: 2.5, y: 0.8, z: 0 } },
        mesh: { shape: "roundedBox", size: { x: 1.05, y: 0.2, z: 0.75 }, color: "dark-wood" },
        interactable: { once: true, rangeM: 1.8, offset: { x: 0, y: 0.5, z: 0 } },
      },
    ],
    setup(world) {
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 3 } });
    },
  }),
});
