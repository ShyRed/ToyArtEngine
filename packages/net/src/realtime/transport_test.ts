import { assert, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, type ToyArtError } from "@toyart/core";
import { type OwnedEntityState, type OwnedUpdate } from "../generated/protocol.g.ts";
import { decodeMessage, decodeMessageJson, encodeMessage } from "../generated/protocol_codec.g.ts";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import { BACKPRESSURE_BYTES, utf8Length } from "./transport.ts";

/** An OwnedUpdate with `clientSeq`. */
function ownedUpdate(clientSeq: number): { type: "OwnedUpdate"; data: OwnedUpdate } {
  return { type: "OwnedUpdate", data: { clientSeq, playerId: 1, entities: [] } };
}

Deno.test("msgpack sends one binary frame per message; json sends text frames", async () => {
  const rig = createFakeRealtimeRig();
  const binary = await rig.connected();
  const [helloFrame] = rig.server.sockets[0].sent;
  assert(helloFrame instanceof Uint8Array);
  assertEquals(decodeMessage(helloFrame).type, "Hello");
  binary.close();

  const text = await rig.connected({ encoding: "json" });
  const [jsonHello] = rig.server.sockets[1].sent;
  assertEquals(typeof jsonHello, "string");
  assertEquals(decodeMessageJson(jsonHello as string).type, "Hello");
  assertEquals(text.welcome?.playerId, 2, "the JSON Welcome was decoded");
  text.close();
});

Deno.test("send() is TAE8111 when not connected and refuses toClient messages", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = rig.client();
  const notConnected = assertThrows(() => realtime.send(ownedUpdate(1))) as ToyArtError;
  assertEquals(notConnected.code, "TAE8111");
  const connected = await rig.connected();
  const wrongWay = assertThrows(() =>
    connected.send({ type: "Pong", data: { clientTimeMs: 0, serverTimeMs: 0 } } as never)
  ) as ToyArtError;
  assertEquals(wrongWay.code, "TAE8107");
  connected.close();
});

Deno.test("an invalid message is TAE8107 and never leaves the client", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  const before = rig.server.sockets[0].sent.length;
  const error = assertThrows(() =>
    realtime.send({
      type: "OwnedUpdate",
      data: { clientSeq: 1, playerId: 0, entities: [] }, // playerId must be ≥ 1
    })
  ) as ToyArtError;
  assertEquals(error.code, "TAE8107");
  assertEquals(rig.server.sockets[0].sent.length, before);
  realtime.close();
});

Deno.test("under backpressure the queued OwnedUpdates are merged into the newest", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  await rig.clock.advance(1000);
  const socket = rig.server.sockets[0];
  socket.bufferedAmount = BACKPRESSURE_BYTES + 1;
  const pose = { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 };
  const still = { x: 0, y: 0, z: 0 };
  const state = (fields: Partial<OwnedEntityState>): OwnedEntityState => ({
    netId: 7,
    transform: pose,
    velocity: still,
    teleport: false,
    level: null,
    prefab: null,
    components: [],
    removedComponents: [],
    ...fields,
  });
  // The older update carries one-shot deltas a newer one does not repeat.
  realtime.send({
    type: "OwnedUpdate",
    data: {
      clientSeq: 1,
      playerId: 1,
      entities: [state({
        teleport: true,
        level: "level.b",
        prefab: "prefab.hero",
        components: [{ componentId: 1, data: new Uint8Array([1]) }, {
          componentId: 2,
          data: new Uint8Array([2]),
        }],
        removedComponents: [3, 4],
      })],
    },
  });
  realtime.send({ type: "ListRooms", data: { requestId: 99, level: "" } });
  realtime.send({
    type: "OwnedUpdate",
    data: {
      clientSeq: 2,
      playerId: 1,
      entities: [state({ components: [{ componentId: 4, data: new Uint8Array([9]) }] })],
    },
  });
  realtime.send({
    type: "OwnedUpdate",
    data: {
      clientSeq: 3,
      playerId: 1,
      entities: [state({
        transform: { ...pose, x: 500 },
        components: [{ componentId: 2, data: new Uint8Array([5]) }],
        removedComponents: [1],
      })],
    },
  });
  const sentBefore = socket.sent.length;
  await rig.clock.advance(200);
  assertEquals(socket.sent.length, sentBefore, "nothing is sent while backpressured");
  socket.bufferedAmount = 0;
  await rig.clock.advance(50);
  const types = socket.sent.slice(sentBefore).map((frame) => decodeMessage(frame as Uint8Array));
  assertEquals(types.map((m) => m.type), ["ListRooms", "OwnedUpdate"]);
  const kept = types[1].data as OwnedUpdate;
  assertEquals(kept.clientSeq, 3);
  assertEquals(kept.entities.length, 1);
  const merged = kept.entities[0];
  assertEquals(merged.transform.x, 500, "the newest pose");
  assertEquals(merged.teleport, true);
  assertEquals(merged.level, "level.b");
  assertEquals(merged.prefab, "prefab.hero");
  assertEquals(
    merged.components.map((blob) => [blob.componentId, [...blob.data]]),
    [[4, [9]], [2, [5]]],
    "1 was removed later, 2 was replaced by a newer blob",
  );
  assertEquals(merged.removedComponents, [3, 1], "4 was sent again later");
  realtime.close();
});

Deno.test("without backpressure OwnedUpdates are not coalesced", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  const socket = rig.server.sockets[0];
  const sentBefore = socket.sent.length;
  realtime.send(ownedUpdate(1));
  realtime.send(ownedUpdate(2));
  assertEquals(socket.sent.length, sentBefore + 2, "flushed at once");
  realtime.close();
});

Deno.test("a frame that does not decode logs TAE8107 and reconnects (close 4002)", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  const logs = captureLogs();
  rig.server.connections[0].socket.send(new Uint8Array([0xc1]));
  await rig.clock.advance(0);
  logs.dispose();
  assert(logs.records.some((record) => record.code === "TAE8107"));
  assertEquals(realtime.status, "reconnecting");
  assertEquals(realtime.lastError?.code, "TAE8107");
  assertEquals(rig.server.sockets[0].closeEvent?.code, 4002);
  await rig.clock.advance(1000);
  assertEquals(realtime.status, "connected");
  realtime.close();
});

Deno.test("a toServer message from the server is TAE8107", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  const logs = captureLogs();
  rig.server.connections[0].socket.send(
    encodeMessage({ type: "Ping", data: { clientTimeMs: 1, rttMs: 0 } }).slice(),
  );
  await rig.clock.advance(0);
  logs.dispose();
  assertEquals(realtime.lastError?.code, "TAE8107");
  realtime.close();
});

Deno.test("on() handlers get the decoded data; a throwing handler does not stop the others", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  const seen: number[] = [];
  realtime.on("Correction", () => {
    throw new Error("handler bug");
  });
  const off = realtime.on("Correction", (correction) => seen.push(correction.netId));
  const correction = {
    type: "Correction" as const,
    data: {
      netId: 7,
      clientSeq: 3,
      reason: "speed" as const,
      transform: { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 },
      velocity: { x: 0, y: 0, z: 0 },
    },
  };
  const logs = captureLogs();
  rig.server.send(1, correction);
  await rig.clock.advance(0);
  off();
  rig.server.send(1, correction);
  await rig.clock.advance(0);
  logs.dispose();
  assertEquals(seen, [7]);
  assertEquals(realtime.status, "connected");
  realtime.close();
});

Deno.test("under backpressure only OwnedUpdates of one Player are merged (M20 guest seats)", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  await rig.clock.advance(1000);
  const socket = rig.server.sockets[0];
  socket.bufferedAmount = BACKPRESSURE_BYTES + 1;
  const send = (clientSeq: number, playerId: number) =>
    realtime.send({ type: "OwnedUpdate", data: { clientSeq, playerId, entities: [] } });
  send(1, 1);
  send(2, 5);
  send(3, 1);
  send(4, 5);
  const sentBefore = socket.sent.length;
  socket.bufferedAmount = 0;
  await rig.clock.advance(50);
  const sent = socket.sent.slice(sentBefore).map((frame) =>
    decodeMessage(frame as Uint8Array).data as OwnedUpdate
  );
  assertEquals(sent.map((update) => [update.playerId, update.clientSeq]), [[1, 3], [5, 4]]);
  realtime.close();
});

Deno.test("utf8Length counts UTF-8 bytes", () => {
  for (const text of ["", "toy", "toy-ä✓", "😀x"]) {
    assertEquals(utf8Length(text), new TextEncoder().encode(text).byteLength);
  }
});
