/**
 * M13 §7.1 over the real client and the fake server's Open World Room: `RoomJoined.openWorld`
 * reaches `chunks.info`; requests are batched per flush, "now" first, deduplicated and flow
 * controlled; `full` answers bring Critical Data (known revisions skip it), `low` answers a Chunk
 * Summary; refusals log TAE8121 once per reason (`realtime_chunks_refusal_test.ts`: which stay refused, back-off, `retry`); `withhold`
 * drops replies; a resume requests every wanted Chunk again with its known revision.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { ChunkWant, EditOp } from "../generated/protocol.g.ts";
import type { RealtimeClient } from "../realtime/realtime_types.ts";
import { createFakeRealtimeRig, type FakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import type { FakeOpenWorldOptions } from "../testing/fake_realtime_open_world.ts";
import { loadReceiver } from "../critical/realtime_critical.ts";
import { CHUNK_FLUSH_FALLBACK_MS, MAX_OUTSTANDING_CHUNK_REQUESTS } from "./realtime_chunks.ts";
import { loadSummaryDecoder } from "./summary_decode.ts";

const LEVEL = "level.world";

async function openWorld(options: FakeOpenWorldOptions = {}) {
  await loadReceiver();
  await loadSummaryDecoder();
  const rig = createFakeRealtimeRig();
  rig.server.openWorld.enableLevel(LEVEL, options);
  const client = await rig.connected();
  const joining = client.quickJoin(LEVEL);
  await rig.clock.advance(0);
  await joining;
  return { rig, client };
}

/** The wants of every ChunkRequest the server received, per message. */
function requests(rig: FakeRealtimeRig): ChunkWant[][] {
  return rig.server.receivedOf("ChunkRequest").map((request) => request.wants);
}

async function flushed(rig: FakeRealtimeRig, client: RealtimeClient) {
  client.chunks.flush();
  await rig.clock.advance(0);
}

Deno.test("RoomJoined.openWorld reaches chunks.info; RoomInfo says openWorld", async () => {
  const { rig, client } = await openWorld({ info: { lowDetailRadius: 4, editsPerSecond: 5 } });
  try {
    assertEquals(client.chunks.info?.lowDetailRadius, 4);
    assertEquals(client.chunks.info?.editsPerSecond, 5);
    assertEquals(client.room?.info.openWorld, true);
    const plain = await rig.connected();
    const joining = plain.quickJoin("level.other");
    await rig.clock.advance(0);
    await joining;
    assertEquals(plain.chunks.info, null);
    plain.close();
  } finally {
    client.close();
  }
});

Deno.test("wants are batched per flush, now first, deduplicated and capped by flow control", async () => {
  const { rig, client } = await openWorld({ autoAnswer: false });
  try {
    const ahead = [];
    for (let x = -3; x <= 3; x++) {
      for (let z = -2; z <= 2; z++) {
        ahead.push({ key: { x, z }, detail: "low" as const, priority: "ahead" as const });
      }
    }
    client.chunks.request(ahead);
    client.chunks.request([
      { key: { x: 3, z: 2 }, detail: "low", priority: "now" }, // merges into the queued want
      { key: { x: 0, z: 0 }, detail: "full", priority: "now" }, // replaces the low want
    ]);
    assertEquals(requests(rig).length, 0, "nothing before a flush");
    await flushed(rig, client);
    const [first] = requests(rig);
    assertEquals(first.length, MAX_OUTSTANDING_CHUNK_REQUESTS);
    assertEquals(first.slice(0, 2).map((want) => [want.chunkX, want.chunkZ, want.detail]), [
      [3, 2, "low"],
      [0, 0, "full"],
    ]);
    assertEquals(new Set(first.map((want) => `${want.chunkX},${want.chunkZ}`)).size, first.length);
    assertEquals(client.chunks.outstanding, MAX_OUTSTANDING_CHUNK_REQUESTS);
    await flushed(rig, client);
    assertEquals(requests(rig).length, 1, "no capacity, no message");

    client.chunks.request([{ key: { x: 0, z: 0 }, detail: "full", priority: "now" }]);
    rig.server.openWorld.answerPending();
    await rig.clock.advance(0);
    assertEquals(client.chunks.outstanding, 0);
    await rig.clock.advance(CHUNK_FLUSH_FALLBACK_MS);
    const second = requests(rig)[1];
    assertEquals(second.length, 35 - MAX_OUTSTANDING_CHUNK_REQUESTS, "the rest; 0,0 was answered");
  } finally {
    client.close();
  }
});

Deno.test("full brings Critical Data once; known() sends the revision; low brings a summary", async () => {
  const { rig, client } = await openWorld({ height: 2 });
  try {
    client.chunks.request([
      { key: { x: 1, z: 0 }, detail: "full", priority: "now" },
      { key: { x: 5, z: -5 }, detail: "low", priority: "ahead" },
    ]);
    await flushed(rig, client);
    assertEquals(client.critical.get({ x: 1, z: 0 })?.revision, 1);
    assertEquals(client.chunks.known({ x: 1, z: 0 }), { revision: 1, editSeq: 0 });
    assertEquals(client.chunks.known({ x: 9, z: 9 }), null);
    const summary = client.chunks.summaries.get({ x: 5, z: -5 });
    assertEquals(summary?.terrain.samples, 17);
    assertEquals(summary?.terrain.heights[100], 2);
    assertEquals(rig.server.openWorld.subscribers(rig.server.rooms[0], { x: 1, z: 0 }).length, 1);

    let data = 0;
    client.on("CriticalData", () => data++);
    client.chunks.request([{ key: { x: 1, z: 0 }, detail: "full", priority: "now" }]);
    await flushed(rig, client);
    assertEquals(requests(rig)[1][0].knownRevision, 1);
    assertEquals(data, 0, "the known revision is current: no CriticalData");
    client.chunks.release([{ x: 1, z: 0 }]);
    await flushed(rig, client);
    assertEquals(rig.server.receivedOf("ChunkRelease")[0].chunks, [{ chunkX: 1, chunkZ: 0 }]);
    assertEquals(rig.server.openWorld.subscribers(rig.server.rooms[0], { x: 1, z: 0 }), []);
    assertEquals(client.chunks.known({ x: 1, z: 0 })?.revision, 1, "kept in the LRU");
  } finally {
    client.close();
  }
});

Deno.test("refusals log TAE8121 once per reason and stay refused until clearRefused", async () => {
  const logs = captureLogs();
  const { rig, client } = await openWorld({
    info: { bounded: true, minChunkX: -2, minChunkZ: -2, maxChunkX: 2, maxChunkZ: 2 },
  });
  try {
    client.chunks.request([
      { key: { x: 3, z: 0 }, detail: "low", priority: "ahead" },
      { key: { x: 0, z: 3 }, detail: "low", priority: "ahead" },
    ]);
    await flushed(rig, client);
    assert(client.chunks.isRefused({ x: 3, z: 0 }));
    assertEquals(client.chunks.outstanding, 0);
    assertEquals(logs.records.filter((record) => record.code === "TAE8121").length, 1);
    client.chunks.request([{ key: { x: 3, z: 0 }, detail: "low", priority: "now" }]);
    await flushed(rig, client);
    assertEquals(requests(rig).length, 1, "a refused Chunk is not asked for again");
    client.chunks.clearRefused();
    client.chunks.request([{ key: { x: 3, z: 0 }, detail: "low", priority: "now" }]);
    await flushed(rig, client);
    assertEquals(requests(rig).length, 2);
  } finally {
    client.close();
    logs.dispose();
  }
});

Deno.test("withhold drops replies; switching it off requests the Chunk again", async () => {
  const { rig, client } = await openWorld();
  try {
    client.chunks.withhold({ x: 0, z: 0 }, true);
    client.chunks.request([{ key: { x: 0, z: 0 }, detail: "full", priority: "now" }]);
    await flushed(rig, client);
    assertEquals(client.critical.get({ x: 0, z: 0 }), undefined);
    assertEquals(client.chunks.outstanding, 0);
    client.chunks.withhold({ x: 0, z: 0 }, false);
    await flushed(rig, client);
    assertEquals(requests(rig).length, 2);
    assertEquals(client.critical.get({ x: 0, z: 0 })?.revision, 1);
  } finally {
    client.close();
  }
});

Deno.test("a resume requests every wanted Chunk again with its known revision", async () => {
  const { rig, client } = await openWorld();
  try {
    client.chunks.request([
      { key: { x: 0, z: 0 }, detail: "full", priority: "now" },
      { key: { x: 2, z: 2 }, detail: "low", priority: "ahead" },
    ]);
    await flushed(rig, client);
    rig.server.dropAll();
    await rig.clock.advance(1000);
    assertEquals(client.welcome?.resumed, true);
    assertEquals(client.chunks.info !== null, true);
    await flushed(rig, client);
    const again = requests(rig)[1];
    assertEquals(again.map((want) => [want.chunkX, want.chunkZ, want.knownRevision]), [
      [0, 0, 1],
      [2, 2, 0],
    ]);
    const leaving = client.leaveRoom();
    await rig.clock.advance(0);
    await leaving;
    assertEquals(client.chunks.info, null);
    assertEquals(client.chunks.known({ x: 0, z: 0 }), null);
  } finally {
    client.close();
  }
});

Deno.test("a rejoin of the same Game World after a lost session resyncs from the known edit seq", async () => {
  await loadReceiver();
  await loadSummaryDecoder();
  const rig = createFakeRealtimeRig({ resumeGraceMs: 2000 });
  rig.server.openWorld.enableLevel(LEVEL);
  const client = await rig.connected();
  try {
    const joining = client.quickJoin(LEVEL);
    await rig.clock.advance(0);
    await joining;
    const home = { x: 0, z: 0 };
    client.chunks.request([{ key: home, detail: "full", priority: "now" }]);
    await flushed(rig, client);
    const op: Omit<EditOp, "seq"> = {
      chunkX: 0,
      chunkZ: 0,
      kind: "kitPiece",
      stableId: "",
      prefab: "",
      transform: null,
      components: [],
      terrain: null,
      kitPiece: {
        kit: "kit.blocks",
        cellSizeMm: 2000,
        layerHeightMm: 1000,
        x: 1,
        y: 0,
        z: 1,
        piece: "auto",
        rotation: 0,
        remove: false,
      },
    };
    client.chunks.editLayers.apply({ ...op, seq: 1 }); // as net.receive applies a live op
    assertEquals(client.chunks.known(home)?.editSeq, 1);
    // The session is lost (a server restart): Hellos go unanswered until the grace is over.
    rig.server.intercept = (_connection, message) => message.type === "Hello";
    rig.server.dropAll();
    await rig.clock.advance(5000);
    rig.server.intercept = null;
    for (let i = 0; i < 30 && client.status !== "connected"; i++) {
      await rig.clock.advance(1000);
    }
    assertEquals(client.welcome?.resumed, false);
    client.chunks.release([home]); // the engine releases everything while it has no Room
    const rejoining = client.quickJoin(LEVEL);
    await rig.clock.advance(0);
    await rejoining;
    assertEquals(client.chunks.known(home), { revision: 1, editSeq: 1 }, "Critical Data kept");
    let data = 0;
    client.on("CriticalData", () => data++);
    client.chunks.request([{ key: home, detail: "full", priority: "now" }]);
    await flushed(rig, client);
    const last = requests(rig).at(-1)!;
    assertEquals(
      last.map((want) => [want.chunkX, want.chunkZ, want.knownRevision, want.knownEditSeq]),
      [[0, 0, 1, 1]],
    );
    assertEquals(data, 0, "no Critical Data downloaded again");
    assertEquals(client.critical.get(home)?.revision, 1);
  } finally {
    client.close();
  }
});
