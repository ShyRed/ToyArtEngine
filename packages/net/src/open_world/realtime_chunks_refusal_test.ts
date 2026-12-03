/**
 * M13 §7.1, §8.5, §11.2 and §18 over the real client and the fake server's Open World Room: an
 * `unavailable`, `queueFull` or `outOfRange` refusal is retried after a back-off that doubles, with no ring centre
 * move; `retry()` lifts a sticky refusal and sends the want; flow control never keeps more wants
 * outstanding than the server's `maxQueuedRequests`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { ChunkRefusalReason, ChunkWant } from "../generated/protocol.g.ts";
import type { RealtimeClient } from "../realtime/realtime_types.ts";
import { createFakeRealtimeRig, type FakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import type { FakeOpenWorldOptions } from "../testing/fake_realtime_open_world.ts";
import { loadReceiver } from "../critical/realtime_critical.ts";
import { CHUNK_RETRY_DELAY_MS } from "./realtime_chunks.ts";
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

/** Refuses Chunk 1,0 with `reason` for its first `times` wants. */
function refuseFirst(rig: FakeRealtimeRig, reason: ChunkRefusalReason, times: number) {
  let refused = 0;
  rig.server.openWorld.refuse = (_player, want) =>
    want.chunkX === 1 && want.chunkZ === 0 && refused++ < times ? reason : null;
}

for (const reason of ["unavailable", "queueFull", "outOfRange"] as const) {
  Deno.test(`a ${reason} refusal is asked for again after the back-off, the centre unmoved`, async () => {
    const { rig, client } = await openWorld();
    try {
      refuseFirst(rig, reason, 1);
      client.chunks.request([{ key: { x: 1, z: 0 }, detail: "full", priority: "now" }]);
      await flushed(rig, client);
      assertEquals(client.chunks.isRefused({ x: 1, z: 0 }), false, "transient, not refused");
      assertEquals(client.critical.get({ x: 1, z: 0 }), undefined);
      client.chunks.request([{ key: { x: 1, z: 0 }, detail: "full", priority: "now" }]);
      await flushed(rig, client);
      assertEquals(requests(rig).length, 1, "no want while backing off");

      await rig.clock.advance(CHUNK_RETRY_DELAY_MS + 100); // the retry and the fallback flush
      assertEquals(requests(rig).length, 2, "asked for again without clearRefused");
      assertEquals(client.critical.get({ x: 1, z: 0 })?.revision, 1);
    } finally {
      client.close();
    }
  });
}

Deno.test("the back-off doubles while the Chunk stays unavailable", async () => {
  const { rig, client } = await openWorld();
  try {
    refuseFirst(rig, "unavailable", 2);
    client.chunks.request([{ key: { x: 1, z: 0 }, detail: "full", priority: "now" }]);
    await flushed(rig, client);
    await rig.clock.advance(CHUNK_RETRY_DELAY_MS + 100);
    assertEquals(requests(rig).length, 2, "first retry after the first delay");
    await rig.clock.advance(CHUNK_RETRY_DELAY_MS + 100);
    assertEquals(requests(rig).length, 2, "the second waits twice as long");
    await rig.clock.advance(CHUNK_RETRY_DELAY_MS);
    assertEquals(requests(rig).length, 3);
    assertEquals(client.critical.get({ x: 1, z: 0 })?.revision, 1);
  } finally {
    client.close();
  }
});

Deno.test("retry() lifts a sticky refusal and sends the want (the hold's re-request)", async () => {
  const { rig, client } = await openWorld();
  try {
    refuseFirst(rig, "outOfBounds", 1);
    const want = { key: { x: 1, z: 0 }, detail: "full", priority: "now" } as const;
    client.chunks.request([want]);
    await flushed(rig, client);
    assert(client.chunks.isRefused({ x: 1, z: 0 }));
    client.chunks.request([want]);
    await flushed(rig, client);
    assertEquals(requests(rig).length, 1, "request() skips a refused Chunk");
    client.chunks.retry([want]);
    await flushed(rig, client);
    assertEquals(requests(rig).length, 2, "retry() sends it");
    assertEquals(client.chunks.isRefused({ x: 1, z: 0 }), false);
    assertEquals(client.critical.get({ x: 1, z: 0 })?.revision, 1);
  } finally {
    client.close();
  }
});

Deno.test("flow control keeps at most maxQueuedRequests wants outstanding", async () => {
  const { rig, client } = await openWorld({ autoAnswer: false, info: { maxQueuedRequests: 4 } });
  const refusals: string[] = [];
  client.on("ChunkRefused", (refused) => refusals.push(refused.reason));
  try {
    const wants = [];
    for (let x = -2; x <= 2; x++) {
      for (let z = -1; z <= 1; z++) {
        wants.push({ key: { x, z }, detail: "low" as const, priority: "ahead" as const });
      }
    }
    client.chunks.request(wants);
    await flushed(rig, client);
    while (client.chunks.outstanding > 0) {
      assert(client.chunks.outstanding <= 4, `${client.chunks.outstanding} outstanding`);
      assert(rig.server.openWorld.pendingCount(rig.server.rooms[0]) <= 4);
      rig.server.openWorld.answerPending();
      await rig.clock.advance(0); // the answers arrive
      await flushed(rig, client);
    }
    assertEquals(requests(rig).map((batch) => batch.length), [4, 4, 4, 3]);
    assertEquals(refusals, [], "no queueFull");
  } finally {
    client.close();
  }
});
