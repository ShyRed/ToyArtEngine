/**
 * Dropping marbles (in a Room): `R` (Action `dropMarble`) calls the Game Action `DropMarble`. Its
 * Rule Handler (`Server/Rules/DropMarbleHandler.cs`) takes one marble from the inventory and places
 * a new `prefab.marble` at the Player Character through the Game World's Edit Layer, so every client
 * spawns it and it is still there after a server restart. Offline there is no inventory, so `R`
 * does nothing.
 *
 * @module
 */

import { defineSystem } from "@toyart/engine";
import { DropMarble } from "./generated/game_protocol.g.ts";
import { joinedRoom, warnFailed } from "./online.ts";

/** Tick: `dropMarble` pressed in a Room drops one marble (the server decides). */
export const dropMarbles = defineSystem({
  doc: "R in a Room drops one marble at the Player Character (Game Action DropMarble).",
  run(world) {
    if (!world.resource("input").pressed("dropMarble")) return;
    const online = joinedRoom(world);
    if (online === null) return;
    const marbles = world.resource("marbles");
    online.actions.call(DropMarble, {}).then(
      // The Player stands on the new marble: do not collect it until the Player walked away.
      (result) => marbles.dropped.push(result.stableId),
      (error) => warnFailed(world, "Dropping a marble failed", error),
    );
  },
});
