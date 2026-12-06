/**
 * M20 contract §11.5: guest seats of the realtime client over the fake realtime server. Seating,
 * refusals (TAE8007 at info), `{ player: slot }` on Game Actions, Entity messages and ownership,
 * removal, forgetting the seats on a Level change, and re-binding them on a resume.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, ToyArtError } from "@toyart/core";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import { TestCollect } from "../testing/fake_game_protocol.ts";
import { FakeRealtimeClient } from "../replication/testing_fake_client.ts";

const LEVEL = "level.tabletop";

/** A connected client in a Room of the rig. */
async function inRoom(rig = createFakeRealtimeRig()) {
  const realtime = await rig.connected();
  realtime.setDeclaredComponents(["characterState"]);
  const joining = realtime.quickJoin(LEVEL);
  await rig.clock.advance(0);
  const joined = await joining;
  return { ...rig, realtime, joined };
}

/** Seats `slot` and lets the fake server answer. */
async function seat(rig: Awaited<ReturnType<typeof inRoom>>, slot: number) {
  const seating = rig.realtime.localPlayers.add(slot);
  await rig.clock.advance(0);
  return await seating;
}

Deno.test("add seats a Local Player as a Player of its own on the same connection", async () => {
  const rig = await inRoom();
  const { realtime, server, joined } = rig;
  const seated = await seat(rig, 1);
  assert(seated.playerId !== joined.playerId);
  assert(seated.playerNetId !== joined.playerNetId);
  assertEquals(server.receivedOf("AddLocalPlayer")[0].components, ["characterState"]);
  assertEquals(realtime.localPlayers.seats.get(1), seated);
  assertEquals(realtime.localPlayers.playerIdOf(0), joined.playerId);
  assertEquals(realtime.localPlayers.playerIdOf(1), seated.playerId);
  assertEquals(realtime.localPlayers.slotOf(seated.playerId), 1);
  assertEquals(realtime.ownerOf(seated.playerNetId), seated.playerId);
  assertEquals(await realtime.localPlayers.add(1), seated, "a seated slot resolves at once");
  assertEquals(server.sockets.length, 1, "one connection");
  realtime.close();
});

Deno.test("a full Room refuses the seat with TAE8007 logged at info", async () => {
  const rig = await inRoom(createFakeRealtimeRig({ maxPlayers: 2 }));
  await seat(rig, 1);
  const logs = captureLogs();
  try {
    const refused = assertRejects(() => rig.realtime.localPlayers.add(2), ToyArtError);
    await rig.clock.advance(0);
    const error = await refused;
    assertEquals(error.code, "TAE8007");
    assertEquals(error.details, { slot: 2, reason: "full" });
    // info carries no code field (only warn and error take a ToyArtError): it is in the data.
    const logged = logs.records.filter((record) =>
      (record.data as { code?: string } | undefined)?.code === "TAE8007"
    );
    assertEquals(logged.map((record) => record.level), ["info"]);
  } finally {
    logs.dispose();
    rig.realtime.close();
  }
});

Deno.test("add outside a Room rejects with TAE8007 notInRoom without sending", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  const logs = captureLogs();
  try {
    const error = await assertRejects(() => realtime.localPlayers.add(1), ToyArtError);
    assertEquals(error.details, { slot: 1, reason: "notInRoom" });
    assertEquals(rig.server.receivedOf("AddLocalPlayer").length, 0);
    await assertRejects(() => realtime.localPlayers.add(4), RangeError);
  } finally {
    logs.dispose();
    realtime.close();
  }
});

Deno.test("{ player: slot } fills playerId; a slot without a seat is TAE8007", async () => {
  const rig = await inRoom();
  const { realtime, server } = rig;
  const seated = await seat(rig, 1);
  const request = { stableId: "marble-1" };
  realtime.callAction(TestCollect, request, { player: 1 }).catch(() => {});
  realtime.callAction(TestCollect, request).catch(() => {});
  realtime.requestOwnership(42, { player: 1 }).catch(() => {});
  await rig.clock.advance(0);
  assertEquals(server.receivedOf("GameAction").map((sent) => sent.playerId), [seated.playerId, 0]);
  assertEquals(server.receivedOf("RequestOwnership")[0].playerId, seated.playerId);
  const unseated = await assertRejects(
    () => realtime.callAction(TestCollect, request, { player: 2 }),
    ToyArtError,
  );
  assertEquals(unseated.code, "TAE8007");
  assertEquals(unseated.details, { slot: 2, reason: "notSeated" });
  realtime.close();
});

Deno.test("remove gives the seat back; a Level change forgets every seat", async () => {
  const rig = await inRoom();
  const { realtime, server } = rig;
  const first = await seat(rig, 1);
  await seat(rig, 2);
  const changes: number[] = [];
  realtime.localPlayers.onChange((players) => changes.push(players.seats.size));
  realtime.localPlayers.remove(1);
  await rig.clock.advance(0);
  assertEquals(server.receivedOf("RemoveLocalPlayer"), [{ slot: 1 }]);
  assertEquals(realtime.ownsNetId(first.playerNetId), false);
  const room = server.room(rig.joined.info.roomId)!;
  server.authority.changeLevel(room, "level.next");
  await rig.clock.advance(0);
  assertEquals(realtime.localPlayers.seats.size, 0);
  assertEquals(changes, [1, 0]);
  realtime.close();
});

Deno.test("a resume re-binds the guest seats from Welcome.localPlayers", async () => {
  const rig = await inRoom();
  const { realtime, server, clock } = rig;
  const seated = await seat(rig, 1);
  server.dropAll();
  await clock.advance(0);
  await clock.advance(1000);
  assertEquals(realtime.welcome?.resumed, true);
  const rebound = realtime.localPlayers.seats.get(1);
  assertEquals(rebound?.playerId, seated.playerId);
  assertEquals(rebound?.playerNetId, seated.playerNetId);
  assertEquals(rebound?.spawn, null);
  assert(realtime.ownsNetId(seated.playerNetId));
  realtime.close();
});

Deno.test("an add that times out gives the slot back; a late answer is not removed under a retry", async () => {
  const client = new FakeRealtimeClient();
  client.enterRoom(3, 7);
  const failed = assertRejects(() => client.localPlayers.add(1), ToyArtError);
  client.advanceTimers(10_000);
  assertEquals((await failed).code, "TAE8104");
  assertEquals(client.sentOf("RemoveLocalPlayer"), [{ slot: 1 }], "the reservation is given back");

  const retry = client.localPlayers.add(1);
  const [first, second] = client.sentOf("AddLocalPlayer");
  const answer = { slot: 1, playerId: 5, playerNetId: 9, spawn: null };
  client.deliver("LocalPlayerAdded", { requestId: first.requestId, ...answer });
  assertEquals(client.sentOf("RemoveLocalPlayer").length, 1, "the retry still waits for the slot");
  client.deliver("LocalPlayerAdded", { requestId: second.requestId, ...answer });
  assertEquals((await retry).playerId, 5);
  assertEquals(client.sentOf("RemoveLocalPlayer").length, 1);
});
