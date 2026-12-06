/**
 * Plugin "game": the Game's own Resources and Systems. Almost everything this side-scroller does
 * comes from the engine's gameplay kit (`createKitPlugin` in `toyart.project.ts`): coins
 * (`collectible`), ladybugs (`patrol`, `stompable`, `contactDamage`, `health`), checkpoints and
 * respawns (`checkpoint`, `respawner`) and the ladybug nest (`spawner`). This Plugin adds only what
 * is particular to this Game: portals that move the whole Room in multiplayer.
 *
 * Add a gameplay feature by writing its Component, Resource and System and listing them here.
 * Gameplay that must be fair across Players is decided by the server: declare a Game Action in
 * `../protocol/schema.ts`, run `deno task codegen` and write its Rule Handler in `Server/Rules/`.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { Online } from "./online.ts";
import { RoomPortals, useRoomPortals } from "./room_portals.ts";

/** Plugin "game": the Room link and the Room portals. */
export const gamePlugin = definePlugin({
  name: "game",
  doc:
    "The side-scroller's own gameplay on top of the kit: the online link and portals that change the Room's Level.",
  resources: [Online, RoomPortals],
  systems: { useRoomPortals },
});
