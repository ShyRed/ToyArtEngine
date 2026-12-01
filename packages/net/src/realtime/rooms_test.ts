import { assertEquals, assertRejects } from "@std/assert";
import type { ToyArtError } from "@toyart/core";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import type { RealtimeClient } from "./realtime_types.ts";

type Rig = ReturnType<typeof createFakeRealtimeRig>;

/** Runs a Room request through the fake server. */
async function run<T>(rig: Rig, request: Promise<T>): Promise<T> {
  await rig.clock.advance(0);
  return await request;
}

/** The rejection of a Room request. */
async function refusal(rig: Rig, request: Promise<unknown>): Promise<ToyArtError> {
  const caught = request.then(() => null, (error: ToyArtError) => error);
  await rig.clock.advance(0);
  const error = await caught;
  if (error === null) throw new Error("the request did not fail");
  return error;
}

Deno.test("quick join puts two clients in one Room; a third Level gets its own", async () => {
  const rig = createFakeRealtimeRig();
  const [a, b, c] = [await rig.connected(), await rig.connected(), await rig.connected()];
  const roomA = await run(rig, a.quickJoin("level.tabletop"));
  const roomB = await run(rig, b.quickJoin("level.tabletop"));
  const roomC = await run(rig, c.quickJoin("level.attic"));
  assertEquals(roomA.info.roomId, roomB.info.roomId);
  assertEquals(roomB.info.players, 2);
  assertEquals(roomC.info.level, "level.attic");
  assertEquals(roomC.info.roomId === roomA.info.roomId, false);
  const requestIds = rig.server.receivedOf("QuickJoin").map((q) => q.requestId);
  assertEquals(requestIds, [1, 1, 1], "each client numbers its requests from 1");
  for (const client of [a, b, c]) client.close();
});

Deno.test("create a private Room, join it by Join Code in any case, list only public Rooms", async () => {
  const rig = createFakeRealtimeRig();
  const host = await rig.connected();
  const guest = await rig.connected();
  const created = await run(rig, host.createRoom({ level: "level.tabletop", isPrivate: true }));
  assertEquals(created.info.isPrivate, true);
  assertEquals(created.info.joinCode.length, 4);
  const joined = await run(rig, guest.joinRoom({ joinCode: created.info.joinCode.toLowerCase() }));
  assertEquals(joined.info.roomId, created.info.roomId);
  assertEquals(await run(rig, guest.listRooms()), []);

  const open = await run(rig, host.createRoom({ level: "level.attic" }));
  const listed = await run(rig, guest.listRooms("level.attic"));
  assertEquals(listed.map((room) => room.roomId), [open.info.roomId]);
  assertEquals(rig.server.receivedOf("ListRooms").at(-1)!.level, "level.attic");
  host.close();
  guest.close();
});

Deno.test("join by Room id; refusals are TAE8104 with the reason", async () => {
  const rig = createFakeRealtimeRig({ maxPlayers: 1 });
  const a = await rig.connected();
  const b = await rig.connected();
  const room = await run(rig, a.createRoom({ level: "level.tabletop" }));
  const full = await refusal(rig, b.joinRoom({ roomId: room.info.roomId }));
  assertEquals(full.code, "TAE8104");
  assertEquals(full.details.reason, "full");
  assertEquals(full.details.request, "joinRoom");
  assertEquals(full.details.code, "TAE8908");
  const missing = await refusal(rig, b.joinRoom({ roomId: "nope" }));
  assertEquals(missing.details.reason, "notFound");
  const invalid = await refusal(rig, b.quickJoin("Not A Level"));
  assertEquals(invalid.details.reason, "invalidLevel");
  assertEquals(b.room, null);
  a.close();
  b.close();
});

Deno.test("a request without an answer times out with TAE8104 reason timeout", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected({ requestTimeoutMs: 3000 });
  rig.server.intercept = (_connection, message) => message.type === "QuickJoin";
  const result = realtime.quickJoin("level.tabletop").then(
    () => null,
    (error: ToyArtError) => error,
  );
  await rig.clock.advance(2999);
  await rig.clock.advance(1);
  const error = await result;
  assertEquals(error?.code, "TAE8104");
  assertEquals(error?.details.reason, "timeout");
  realtime.close();
});

Deno.test("a lost connection rejects waiting requests with TAE8104 reason connectionLost", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  rig.server.intercept = (_connection, message) => message.type === "ListRooms";
  const result = realtime.listRooms().then(() => null, (error: ToyArtError) => error);
  realtime.dropConnection();
  const error = await result;
  assertEquals(error?.details.reason, "connectionLost");
  realtime.close();
});

Deno.test("Room requests while not connected reject with TAE8111", async () => {
  const rig = createFakeRealtimeRig();
  const realtime: RealtimeClient = rig.client();
  for (
    const request of [
      () => realtime.listRooms(),
      () => realtime.createRoom({ level: "level.tabletop" }),
      () => realtime.joinRoom({ joinCode: "ABCD" }),
      () => realtime.quickJoin("level.tabletop"),
      () => realtime.leaveRoom(),
    ]
  ) {
    await assertRejects(request, Error, "TAE8111");
  }
});

Deno.test("leaveRoom resolves on RoomLeft and clears the Room and the name table", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  realtime.setDeclaredComponents(["characterState", "toyBadge"]);
  await run(rig, realtime.quickJoin("level.tabletop"));
  assertEquals(rig.server.receivedOf("QuickJoin")[0].components, ["characterState", "toyBadge"]);
  assertEquals(realtime.components.size, 2);
  assertEquals(realtime.components.idOf("toyBadge"), 2);
  await run(rig, realtime.leaveRoom());
  assertEquals(realtime.room, null);
  assertEquals(realtime.components.size, 0);
  await realtime.leaveRoom(); // not in a Room: resolves without a request
  assertEquals(rig.server.receivedOf("LeaveRoom").length, 1);
  realtime.close();
});

Deno.test("Snapshots add the Component names other clients declared later", async () => {
  const rig = createFakeRealtimeRig();
  const a = await rig.connected();
  a.setDeclaredComponents(["characterState"]);
  await run(rig, a.quickJoin("level.tabletop"));
  const b = await rig.connected();
  b.setDeclaredComponents(["characterState", "toyBadge"]);
  await run(rig, b.quickJoin("level.tabletop"));
  assertEquals(a.components.idOf("toyBadge"), undefined);
  rig.server.tick();
  await rig.clock.advance(0);
  assertEquals(a.components.idOf("toyBadge"), 2);
  assertEquals(a.components.nameOf(2), "toyBadge");
  a.close();
  b.close();
});

Deno.test("single-player mode: quick join makes a private one-Player Room, join is refused", async () => {
  const rig = createFakeRealtimeRig({ mode: "singlePlayer" });
  const a = await rig.connected();
  const b = await rig.connected();
  assertEquals(a.welcome?.mode, "singlePlayer");
  const roomA = await run(rig, a.quickJoin("level.tabletop"));
  const roomB = await run(rig, b.quickJoin("level.tabletop"));
  assertEquals(roomA.info.isPrivate, true);
  assertEquals(roomA.info.maxPlayers, 1);
  assertEquals(roomA.info.roomId === roomB.info.roomId, false);
  assertEquals(await run(rig, a.listRooms()), []);
  const refused = await refusal(rig, b.joinRoom({ joinCode: roomA.info.joinCode }));
  assertEquals(refused.details.reason, "singlePlayer");
  a.close();
  b.close();
});

Deno.test("a server-initiated RoomLeft clears the Room; onStatus listeners hear it", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  const joined = await run(rig, realtime.quickJoin("level.tabletop"));
  let calls = 0;
  const off = realtime.onStatus(() => calls++);
  rig.server.send(joined.playerId, {
    type: "RoomLeft",
    data: { requestId: 0, reason: "roomClosed", code: "" },
  });
  await rig.clock.advance(0);
  off();
  assertEquals(realtime.room, null);
  assertEquals(calls, 1);
  realtime.close();
});
