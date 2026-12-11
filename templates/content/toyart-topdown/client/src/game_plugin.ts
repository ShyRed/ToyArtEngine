/**
 * Plugin "game": the Game's own Components, Resources and Systems. Everything else in the garden
 * comes from the Gameplay Kit (`createKitPlugin` in `../toyart.project.ts`): the gardener's state
 * machine and paths, the dialogue, the key and flower pickups and the gate's Signal. The Plugin
 * also registers the desert's Style Layer (`desert.ts`) that the Level's Style Zone names.
 *
 * Add a gameplay feature by writing its Component and System (see `gate.ts`) and listing them
 * here. Gameplay that must be fair across Players (what a Player owns, what is in the world) is
 * decided by the server: declare a Game Action in `../../protocol/schema.ts`, run
 * `deno task codegen` and write its Rule Handler in `Server/Rules/`.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { registerDesertLayer } from "./desert.ts";
import { GardenGate, gateFromFlag, openGates } from "./gate.ts";
import { Online } from "./online.ts";

/** Plugin "game": the garden gate, the link to the Room and the desert's Style Layer. */
export const gamePlugin = definePlugin({
  name: "game",
  doc:
    "The top-down starter's own rules: the garden gate opens with the key (OpenGate in a Room) and stays open through a world Flag; the desert's Style Layer.",
  components: [GardenGate],
  resources: [Online],
  systems: { gateFromFlag, openGates },
  setup(world) {
    registerDesertLayer(world);
  },
});
