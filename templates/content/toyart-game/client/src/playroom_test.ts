/**
 * Tests of the playroom Level with the Game test kit (`@toyart/engine/testing`): `createTestWorld`
 * starts a headless Game of the Project Definition (its Plugin, Level Scripts, input and content),
 * injects input into Player 1's slot and steps Ticks one by one, so every run is the same. The
 * server half of the kit, `RoomFixture`, tests the Rule Handlers in `../Server.Tests/`.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { teleport } from "@toyart/engine";
import { createTestWorld } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";

Deno.test("Player 1 walks into marble 1 and collects it", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    // Marble 1 lies at x = 3, z = 0: start 1.5 m to its left and walk right for half a second.
    teleport(test.world, test.player(), { x: 1.5, y: 0.5, z: 0 });
    test.axis("move", 1, 0);
    test.stepSeconds(0.5);
    test.axis("move", 0, 0);

    assertEquals(test.world.resource("marbles").collected, 1);
    assertThrows(() => test.entity("marble-1"), Error, "TAE9042");
    assertEquals(test.events("triggerEntered").length > 0, true);
  } finally {
    await test.dispose();
  }
});
