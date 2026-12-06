/**
 * Who simulates (M16 contract §3.2): everything offline, nothing despawned.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame } from "../create_game.ts";
import { isOnline, kitSimulatesHere } from "./kit_simulates_here.ts";

Deno.test("offline, kit Systems simulate every live Entity and no despawned one", () => {
  const game = createGame({ headless: true });
  try {
    const entity = game.world.spawn({ transform: {} });
    game.world.flush();
    assertEquals(isOnline(game.world), false);
    assertEquals(kitSimulatesHere(game.world, entity.id), true);
    game.world.despawn(entity);
    game.world.flush();
    assertEquals(kitSimulatesHere(game.world, entity.id), false);
  } finally {
    game.stop();
  }
});
