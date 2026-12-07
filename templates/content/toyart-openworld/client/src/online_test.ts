/**
 * Headless tests of the Room side of the gameplay with a fake Room and fake Game Actions in the
 * `online` link (no server): in a Room, ringing the bell asks the server (`RingBell`) instead of
 * playing spring locally.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { type GameActions, type GameRoom, teleport } from "@toyart/engine";
import { createTestWorld, type TestWorld } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";
import { RingBell } from "./generated/game_protocol.g.ts";
import { connectOnline } from "./online.ts";

/** A Test World whose `online` link holds a fake joined Room; returns the recorded calls. */
async function startInRoom(): Promise<{ test: TestWorld; calls: string[] }> {
  const test = await createTestWorld({ project: gameProject });
  connectOnline(test.game);
  const calls: string[] = [];
  const link = test.world.resource("online");
  link.room = {
    info: { roomId: "room-1" },
    inventory: { count: (itemId: string) => (itemId === "wood" ? 4 : 0) },
  } as unknown as GameRoom;
  link.actions = {
    call: (action: { name: string }) => {
      calls.push(action.name);
      return Promise.resolve({ started: true });
    },
    localize: () => "",
  } as unknown as GameActions;
  return { test, calls };
}

Deno.test("in a Room the bell calls RingBell and spring waits for the server", async () => {
  const { test, calls } = await startInRoom();
  try {
    const bell = test.world.get(test.entity("bell"))!.transform!.position;
    teleport(test.world, test.player(), { x: bell.x, y: bell.y + 0.5, z: bell.z + 1.5 });
    test.step(10);
    test.press("interact");
    test.step(2);

    assertEquals(calls, [RingBell.name]);
    // The server starts it for everyone (WorldTransformationStarted); nothing plays before that.
    assertEquals(test.events("transformationStarted").length, 0);
  } finally {
    await test.dispose();
  }
});
