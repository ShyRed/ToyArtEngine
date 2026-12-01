import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, type ToyArtError } from "@toyart/core";
import { PROTOCOL_VERSION, type Snapshot } from "../generated/protocol.g.ts";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";

const PLACED = { chunkX: 0, chunkZ: 0, x: 100, y: 0, z: 100, rotation: 3_758_621_184 };

/** A connected client in a Room of the rig. */
async function inRoom(rig = createFakeRealtimeRig()) {
  const realtime = await rig.connected();
  const joining = realtime.quickJoin("level.tabletop");
  await rig.clock.advance(0);
  const joined = await joining;
  return { ...rig, realtime, joined };
}

Deno.test("a dropped socket reconnects after 1, 2, 4, 8, 16 s, then every 30 s", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  rig.server.refuse = "serverFull"; // every attempt fails, so the backoff keeps growing
  realtime.dropConnection();
  assertEquals(realtime.status, "reconnecting");
  assertEquals(realtime.lastError?.code, "TAE8101");

  const delays: number[] = [];
  for (let i = 0; i < 7; i++) {
    assertEquals(realtime.attempt, i + 1);
    const delay = realtime.nextAttemptInMs!;
    delays.push(delay);
    const sockets = rig.server.sockets.length;
    await rig.clock.advance(delay - 1);
    assertEquals(rig.server.sockets.length, sockets, "no attempt before the delay");
    await rig.clock.advance(1);
    assertEquals(rig.server.sockets.length, sockets + 1, "one attempt at the delay");
  }
  assertEquals(delays, [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  realtime.close();
});

Deno.test("nextAttemptInMs counts down and is null while connected", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  assertEquals(realtime.nextAttemptInMs, null);
  realtime.dropConnection();
  await rig.clock.advance(400);
  assertEquals(realtime.nextAttemptInMs, 600);
  await rig.clock.advance(600);
  assertEquals(realtime.status, "connected");
  assertEquals(realtime.attempt, 0);
  assertEquals(realtime.nextAttemptInMs, null);
  realtime.close();
});

Deno.test("a resume within the grace window keeps the Player, the Room and gets a full Snapshot", async () => {
  const { clock, server, realtime, joined } = await inRoom();
  const snapshots: Snapshot[] = [];
  realtime.on("Snapshot", (snapshot) => snapshots.push(snapshot));
  server.tick();
  await clock.advance(50);

  server.dropAll();
  await clock.advance(0);
  assertEquals(realtime.status, "reconnecting");
  assertEquals(realtime.room, joined, "the Room is kept while reconnecting");
  await clock.advance(1000);

  assertEquals(realtime.status, "connected");
  assertEquals(realtime.welcome?.resumed, true);
  assertEquals(realtime.welcome?.playerId, joined.playerId);
  assertEquals(realtime.room?.info.roomId, joined.info.roomId);
  assertEquals(realtime.room?.playerNetId, joined.playerNetId);
  const hellos = server.receivedOf("Hello");
  assertEquals(hellos.length, 2);
  assert(hellos[1].resumeToken !== "", "the second Hello carries the Resume Token");

  server.tick();
  await clock.advance(50);
  assertEquals(snapshots.map((s) => s.full), [true, true]);
  realtime.close();
});

Deno.test("a full Snapshot after a resume brings back the remote Entities", async () => {
  const rig = createFakeRealtimeRig();
  const { clock, server, realtime } = await inRoom(rig);
  const other = await rig.connected();
  const otherJoin = other.quickJoin("level.tabletop");
  await clock.advance(0);
  const otherJoined = await otherJoin;
  other.send({
    type: "OwnedUpdate",
    data: {
      clientSeq: 1,
      playerId: otherJoined.playerId,
      entities: [{
        netId: otherJoined.playerNetId,
        transform: PLACED,
        velocity: { x: 0, y: 0, z: 0 },
        teleport: false,
        level: null,
        prefab: null,
        components: [],
        removedComponents: [],
      }],
    },
  });
  await clock.advance(0);
  server.tick();
  await clock.advance(50);

  realtime.dropConnection();
  await clock.advance(1000);
  const spawns: number[] = [];
  realtime.on("Snapshot", (snapshot) => spawns.push(...snapshot.spawns.map((s) => s.netId)));
  server.tick();
  await clock.advance(50);
  assertEquals(spawns, [otherJoined.playerNetId]);
  realtime.close();
  other.close();
});

Deno.test("a reconnect after the grace window loses the Room with TAE8105", async () => {
  const { clock, server, realtime, joined } = await inRoom(
    createFakeRealtimeRig({ resumeGraceMs: 5000 }),
  );
  const logs = captureLogs();
  try {
    server.refuse = "serverFull";
    realtime.dropConnection(); // attempts at 1 s, 3 s and 7 s
    await clock.advance(6000);
    assertEquals(realtime.status, "reconnecting");
    assertEquals(realtime.room, joined);
    server.refuse = null;
    await clock.advance(1000);
    assertEquals(realtime.status, "connected");
    assertEquals(realtime.welcome?.resumed, false);
    assertEquals(realtime.room, null);
    assertEquals(realtime.lastError?.code, "TAE8105");
    assertEquals(realtime.lastError?.details.roomId, joined.info.roomId);
    assert(logs.records.some((record) => record.code === "TAE8105"));
  } finally {
    logs.dispose();
  }
  realtime.close();
});

Deno.test("Disconnect kicked or replaced closes for good with TAE8106", async () => {
  for (const reason of ["kicked", "replaced"] as const) {
    const { clock, server, realtime, joined } = await inRoom();
    const logs = captureLogs();
    server.disconnect(joined.playerId, reason);
    await clock.advance(0);
    logs.dispose();
    assertEquals(realtime.status, "closed");
    assertEquals(realtime.lastError?.code, "TAE8106");
    assertEquals(realtime.lastError?.details.reason, reason);
    assertEquals(realtime.room, null);
    const sockets = server.sockets.length;
    await clock.advance(60_000);
    assertEquals(server.sockets.length, sockets, "no reconnect");
  }
});

Deno.test("Disconnect with another reason takes the reconnect path and resumes", async () => {
  const { clock, server, realtime, joined } = await inRoom();
  server.disconnect(joined.playerId, "serverShutdown");
  await clock.advance(0);
  assertEquals(realtime.status, "reconnecting");
  await clock.advance(1000);
  assertEquals(realtime.status, "connected");
  assertEquals(realtime.room?.info.roomId, joined.info.roomId);
  realtime.close();
});

Deno.test("close() stops for good; connect() starts again", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  realtime.dropConnection();
  realtime.close();
  assertEquals(realtime.status, "closed");
  assertEquals(realtime.lastError, null);
  const sockets = rig.server.sockets.length;
  await rig.clock.advance(60_000);
  assertEquals(rig.server.sockets.length, sockets);
  assertEquals(rig.clock.pendingTimers, 0, "no timer survives close()");

  const again = realtime.connect();
  await rig.clock.advance(0);
  assertEquals((await again).resumed, false, "close() forgot the Resume Token");
  realtime.close();
});

Deno.test("connect() while reconnecting retries at once", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  realtime.dropConnection();
  assertEquals(realtime.nextAttemptInMs, 1000);
  const retry = realtime.connect();
  await rig.clock.advance(0);
  assertEquals((await retry).resumed, true);
  assertEquals(realtime.status, "connected");
  realtime.close();
});

Deno.test("the first failed attempt rejects connect() with TAE8101 and keeps retrying", async () => {
  const rig = createFakeRealtimeRig({ autoAccept: false });
  const realtime = rig.client();
  const connecting = realtime.connect();
  assertEquals(realtime.status, "connecting");
  const rejected = assertRejects(() => connecting);
  await rig.clock.advance(10_000); // no Welcome within 10 s
  const error = await rejected;
  assertEquals((error as { code?: string }).code, "TAE8101");
  assertEquals((error as ToyArtError).details.stage, "open", "the socket never opened");
  assertEquals(realtime.status, "reconnecting");
  assertEquals(rig.server.sockets[0].closeEvent?.code, 4001);
  await rig.clock.advance(1000);
  rig.server.acceptPending();
  await rig.clock.advance(0);
  assertEquals(realtime.status, "connected");
  realtime.close();
});

Deno.test("setEncoding switches live by reconnecting with the other subprotocol and resuming", async () => {
  const { clock, server, realtime, joined } = await inRoom();
  assertEquals(server.sockets[0].offeredProtocol, "toyart-msgpack");
  const switching = realtime.setEncoding("json");
  await clock.advance(0);
  await switching;
  assertEquals(realtime.encoding, "json");
  assertEquals(realtime.status, "connected");
  assertEquals(server.sockets.at(-1)!.offeredProtocol, "toyart-json");
  assertEquals(typeof server.sockets.at(-1)!.sent[0], "string");
  assertEquals(realtime.welcome?.resumed, true);
  assertEquals(realtime.room?.info.roomId, joined.info.roomId);
  await realtime.setEncoding("json"); // no change: resolves at once
  assertEquals(server.sockets.length, 2);
  realtime.close();
});

Deno.test("with simulated latency a Disconnect kicked sent right before the close still closes for good", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = rig.client({ simulation: { latencyMs: 100 } });
  const connecting = realtime.connect();
  await rig.clock.advance(1000);
  await connecting;
  const joining = realtime.quickJoin("level.tabletop");
  await rig.clock.advance(1000);
  const joined = await joining;
  const logs = captureLogs();
  rig.server.disconnect(joined.playerId, "kicked"); // Disconnect, then the socket closes at once
  await rig.clock.advance(0);
  assertEquals(realtime.status, "connected", "the Disconnect is still in the delay line");
  await rig.clock.advance(200);
  logs.dispose();
  assertEquals(realtime.status, "closed");
  assertEquals(realtime.lastError?.code, "TAE8106");
  const sockets = rig.server.sockets.length;
  await rig.clock.advance(60_000);
  assertEquals(rig.server.sockets.length, sockets, "no reconnect");
});

Deno.test("with simulated latency a Refused versionMismatch before the close is not lost", async () => {
  const rig = createFakeRealtimeRig({ protocolVersion: PROTOCOL_VERSION + 1 });
  const realtime = rig.client({ simulation: { latencyMs: 100 } });
  const logs = captureLogs();
  const outcome = realtime.connect().then(() => null, (error) => error);
  await rig.clock.advance(1000);
  logs.dispose();
  assertEquals((await outcome)?.code, "TAE8102");
  assertEquals(realtime.status, "closed");
  assertEquals(realtime.lastError?.code, "TAE8102");
  await rig.clock.advance(120_000);
  assertEquals(rig.server.sockets.length, 1, "no reconnect");
});

Deno.test("TAE8101 stage: open when the socket closes or the factory throws before open", async () => {
  const rig = createFakeRealtimeRig({ autoAccept: false });
  const realtime = rig.client();
  const rejected = assertRejects(() => realtime.connect());
  await rig.clock.advance(0);
  rig.server.sockets[0].server.fail(); // 1006 before open
  await rig.clock.advance(0);
  assertEquals(((await rejected) as ToyArtError).details.stage, "open");
  realtime.close();

  const throwing = rig.client({
    webSocket: () => {
      throw new Error("no socket");
    },
  });
  const thrown = await assertRejects(() => throwing.connect());
  assertEquals((thrown as ToyArtError).details.stage, "open");
  throwing.close();
});

Deno.test("TAE8101 stage: handshake when a connected socket drops", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  realtime.dropConnection();
  assertEquals(realtime.lastError?.details.stage, "handshake");
  realtime.close();
});
