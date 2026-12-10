/**
 * M24 §6.4 (QA-25): the `authority` ownership checks that moved out of the browser, on
 * `createTestRoom`: two Players request one transferable crate; the request that reaches the server
 * first is granted, the other denied (TAE8927, held), both clients then see the winner as the
 * Owner; the winner releases and the other's request transfers it. The server half is
 * `RoomFixtureNetworkTests.cs` (and the Room tests named in the contract's §6.4 note).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { netTransformAt } from "@toyart/net/testing";
import { createTestRoom, type TestRoom } from "./create_test_room.ts";
import { CRATE, roomWorld } from "./test_room_fixtures.ts";

/** Spawns the crate on the server (the fake server does not read the Level) and binds it. */
async function serverCrate(room: TestRoom): Promise<number> {
  const netId = room.server.rooms[0].spawn({
    stableId: CRATE,
    networked: { delegated: false, transferable: true },
    transform: netTransformAt({ x: 2, y: 0.5, z: 3 }),
  });
  await room.step(5);
  for (const client of room.clients) {
    assertEquals(client.game.automation!.room.ownerOf(CRATE), 0, "bound, owned by the server");
  }
  return netId;
}

Deno.test("authority (moved): of two requests the first to arrive wins; the other is denied", async () => {
  const room = await createTestRoom({
    world: roomWorld(),
    network: [{ latencyMs: 20 }, { latencyMs: 80 }],
  });
  try {
    const [a, b] = room.clients;
    const netId = await serverCrate(room);
    const requests = [a, b].map((client) =>
      client.game.room.requestOwnership(client.entity(CRATE))
    );
    await room.step(10);
    assertEquals(await Promise.all(requests), [true, false]);
    const winner = a.game.room.playerId!;
    assertEquals(room.server.rooms[0].entities.get(netId)!.ownerPlayerId, winner);
    for (const client of [a, b]) {
      assertEquals(client.game.automation!.room.ownerOf(CRATE), winner, "both see the Owner");
    }
    const requested = room.server.receivedOf("RequestOwnership");
    assertEquals(requested.length, 2);
  } finally {
    await room.dispose();
  }
});

Deno.test("authority (moved): the Owner releases and the other Player's request transfers it", async () => {
  const room = await createTestRoom({ world: roomWorld(), network: { latencyMs: 40 } });
  try {
    const [a, b] = room.clients;
    await serverCrate(room);
    const first = a.game.room.requestOwnership(a.entity(CRATE));
    await room.step(5);
    assert(await first, "A is granted the unowned crate");
    const held = b.game.room.requestOwnership(b.entity(CRATE));
    await room.step(5);
    assertEquals(await held, false, "held by A: denied");
    const released = a.game.room.releaseOwnership(a.entity(CRATE));
    await room.step(5);
    await released;
    const transfer = b.game.room.requestOwnership(b.entity(CRATE));
    await room.step(5);
    assert(await transfer, "B is granted it after the release");
    const owner = b.game.room.playerId!;
    for (const client of [a, b]) {
      assertEquals(client.game.automation!.room.ownerOf(CRATE), owner);
    }
  } finally {
    await room.dispose();
  }
});
