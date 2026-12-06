/**
 * Example "dialogue" (GPK-07): talk to the gardener (`dialogueSpeaker` + `interactable` with the
 * "Talk" prompt). The dialogue is a Data Document, `content/dialogues/gardener.dialogue.json`:
 * nodes with String Table keys, a node with two choices, a condition and an effect on the world Flag
 * `metGardener`. Lines without choices show as speech bubbles; choices open the Screen
 * `engine.kit.dialogue` for the Local Player who talked.
 *
 * The lantern is the example's own rule ({@link lightLantern}): it reads the `flags` Resource.
 * Offline the choice writes the Flag at once; online the server checks the choice
 * (`ChooseDialogue`) and the Flag arrives with `FlagsChanged`.
 *
 * @module
 */

import { defineLevel, definePlugin, defineSystem } from "@toyart/engine";
import { defineExample } from "../define_example.ts";
import { block, ground, spawnPlayer } from "../example_scene.ts";

/** The lantern's colours before and after the gardener was helped. */
export const LANTERN_COLORS = { off: "pebble-blue-gray", on: "sunflower" } as const;

/** Lights the lantern once the world Flag `metGardener` is set. */
const lightLantern = defineSystem({
  doc: "Colours the lantern from the metGardener Flag.",
  run(world) {
    const lantern = world.findByName("lantern");
    if (lantern?.mesh === undefined) return;
    const helped = world.resource("flags").get("metGardener") !== 0;
    lantern.mesh.color = helped ? LANTERN_COLORS.on : LANTERN_COLORS.off;
  },
});

/** The example: a gardener to talk to and the lantern the answer lights. */
export const dialogueExample = defineExample({
  name: "dialogue",
  titleKey: "examples.dialogue",
  doc: "Talk to the gardener (interact) and choose to help: the lantern lights up.",
  plugins: [
    definePlugin({
      name: "dialogueExample",
      doc: "Dialogue example: the lantern shows the metGardener Flag.",
      systems: { lantern: lightLantern },
    }),
  ],
  level: defineLevel({
    name: "dialogue",
    perspective: "topDown",
    entities: [
      ground(14, 12),
      {
        name: { value: "gardener" },
        transform: { position: { x: -1.5, y: 0.5, z: -1 } },
        mesh: { shape: "capsule", size: { x: 0.6, y: 1, z: 0.6 }, color: "mint", family: "felt" },
        interactable: { promptKey: "engine.kit.prompt.talk", rangeM: 2 },
        dialogueSpeaker: { dialogue: "dialogue.gardener", bubbleS: 3 },
      },
      block("lanternPost", { x: 2, y: 0.75, z: -2 }, { x: 0.2, y: 1.5, z: 0.2 }, "dark-wood"),
      {
        name: { value: "lantern" },
        transform: { position: { x: 2, y: 1.7, z: -2 } },
        mesh: {
          shape: "roundedBox",
          size: { x: 0.45, y: 0.5, z: 0.45 },
          color: LANTERN_COLORS.off,
          family: "paper",
        },
      },
    ],
    setup(world) {
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 3 } });
    },
  }),
});
