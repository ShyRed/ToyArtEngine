/**
 * Build Mode offline, with the Game test kit: B enters Build Mode, `E` places the selected Kit
 * Piece (a picket fence) 2 m in front of Player 1 on the camp's deck, and B leaves Build Mode
 * again. Offline the Gameplay Kit applies it locally; in a Room the server's `EditKitPiece` would.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createTestWorld } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";
import { connectOnline } from "./online.ts";

Deno.test("Build Mode places a Kit Piece offline", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    connectOnline(test.game);
    test.step(30); // Player 1 lands on the deck.

    test.press("toggleBuild");
    test.step(2);
    const building = test.world.resource("building");
    assert(building.mode?.active, "B enters Build Mode");
    assertEquals(building.mode.selected, 0, "the picket fence is selected");

    test.press("interact");
    test.step(2);
    const fences = test.world.entities.filter((entity) =>
      entity.kitGrid?.kit === "kit.picket-fence"
    );
    assertEquals(fences.length, 1, "Build Mode made a Kit Grid for the fence");
    assertEquals(fences[0].kitGrid!.cells.length, 1, "with one placed piece");
    assertEquals(test.events("transformationStarted").length, 0, "E placed; it rang nothing");

    test.press("toggleBuild");
    test.step(2);
    assertEquals(building.mode.active, false, "B leaves Build Mode");
  } finally {
    await test.dispose();
  }
});
