/**
 * Portals in a Room (`room_portals.ts`): with a joined Room the portal asks the Room to change Level
 * instead of loading the next Level on this client alone. The Room is a stand-in that records the
 * `changeLevel` calls; everything else is the headless Game of the Project Definition.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { type GameActions, type GameRoom, teleport } from "@toyart/engine";
import { createTestWorld } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";

Deno.test("in a Room the portal changes the Room's Level instead of only this client's", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    const asked: string[] = [];
    const room = {
      info: { roomId: "room-1" },
      changeLevel(level: string) {
        asked.push(level);
        return Promise.resolve();
      },
    };
    const link = test.world.resource("online");
    link.room = room as unknown as GameRoom;
    link.actions = {} as GameActions;

    test.step();
    teleport(test.world, test.player(), { x: 40, y: 0.6, z: 0 });
    test.stepSeconds(0.5);

    assertEquals(asked, ["level.meadow-2"]);
    assertEquals(test.world.resource("level").pending, null, "this client does not switch alone");
    assertEquals(test.world.get(test.entity("portal-next"))!.levelPortal!.enabled, false);
  } finally {
    await test.dispose();
  }
});
