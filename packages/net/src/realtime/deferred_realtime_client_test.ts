import { assert, assertEquals, assertRejects, assertStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createFakeRealtimeRig, FAKE_REALTIME_URL } from "../testing/fake_realtime_rig.ts";
import {
  createDeferredRealtimeClient,
  type RealtimeImplementation,
} from "./deferred_realtime_client.ts";
import type { RealtimeClient, RealtimeStatus } from "./realtime_types.ts";

type Rig = ReturnType<typeof createFakeRealtimeRig>;

/** A deferred client of the rig's fake server whose loader counts its calls. */
function deferredOf(rig: Rig, failFirst = false) {
  let loads = 0;
  const load = (): Promise<RealtimeImplementation> => {
    loads++;
    if (failFirst && loads === 1) return Promise.reject(new Error("chunk lost"));
    return Promise.resolve({ createRealtimeClient: (options) => rig.client(options) });
  };
  const client = createDeferredRealtimeClient(
    { serverUrl: FAKE_REALTIME_URL, accessToken: () => "token-deferred" },
    load,
  );
  return { client, loads: () => loads };
}

/** Records every status the client reports. */
function statusesOf(client: RealtimeClient): RealtimeStatus[] {
  const seen: RealtimeStatus[] = [];
  client.onStatus((reported) => {
    assertStrictEquals(reported, client, "listeners get the deferred client");
    seen.push(reported.status);
  });
  return seen;
}

Deno.test("a deferred client is idle and loads nothing until a connection starts", () => {
  const rig = createFakeRealtimeRig();
  const { client, loads } = deferredOf(rig);
  const welcomes: number[] = [];
  client.on("Welcome", (welcome) => welcomes.push(welcome.playerId));
  client.onEvent({ name: "Ping", tag: 1, payload: { kind: "u8" } } as never, () => {});
  client.localPlayers.onChange(() => {});
  client.setDeclaredComponents(["transform"]);
  assertEquals(loads(), 0);
  assertEquals(client.loaded, false);
  assertEquals([client.status, client.welcome, client.room, client.lastError], [
    "idle",
    null,
    null,
    null,
  ]);
  assert(Number.isNaN(client.clock.rttMs));
  assertEquals(client.stats.byType(), []);
  assertEquals(client.levelFlow, { phase: "idle", changeId: 0, level: "" });
  assertEquals([client.ownsNetId(1), client.ownerOf(1), client.pendingActions], [false, null, 0]);
  assertEquals([...client.localPlayers.seats], []);
  assertEquals(client.critical.revision, 0);
  assertEquals(client.chunks.info, null);
  const error = assertThrows(() =>
    client.send({ type: "Ping", data: { clientTimeMs: 0, rttMs: 0 } })
  );
  assert(isToyArtError(error, "TAE8111"));
  assertEquals(welcomes, []);
});

Deno.test("connect loads the implementation once and moves earlier listeners to it", async () => {
  const rig = createFakeRealtimeRig();
  const { client, loads } = deferredOf(rig);
  const statuses = statusesOf(client);
  const welcomes: number[] = [];
  const stop = client.on("RoomJoined", () => welcomes.push(-1));
  client.on("Welcome", (welcome) => welcomes.push(welcome.playerId));
  stop(); // unsubscribed before the load: never called
  client.setDeclaredComponents(["transform", "toyColor"]);
  client.simulation.set({ latencyMs: 0 });

  const connected = client.connect();
  const again = client.connect();
  await rig.clock.advance(0);
  const welcome = await connected;
  await again;
  assertEquals(loads(), 1);
  assertEquals(client.loaded, true);
  assertEquals(client.status, "connected");
  assertEquals(welcomes, [welcome.playerId]);
  assertEquals([...new Set(statuses)], ["connecting", "connected"]);
  assertStrictEquals(await client.load(), await client.load());

  const joined = client.quickJoin("level.tabletop");
  await rig.clock.advance(0);
  assertEquals((await joined).info.level, "level.tabletop");
  assertEquals(rig.server.receivedOf("QuickJoin")[0].components, ["transform", "toyColor"]);
  assertEquals(client.room?.info.level, "level.tabletop");
  client.close();
  assertEquals(client.status, "closed");
});

Deno.test("close before the load reports closed; a close while loading fails that connect", async () => {
  const rig = createFakeRealtimeRig();
  const { client, loads } = deferredOf(rig);
  const statuses = statusesOf(client);
  client.close();
  client.close();
  assertEquals([client.status, statuses, loads()], ["closed", ["closed"], 0]);

  const connecting = client.connect();
  client.close(); // still loading
  const error = await assertRejects(() => connecting);
  assert(isToyArtError(error, "TAE8101"));
  assertEquals(client.status, "closed");
  assertEquals(rig.server.connections.length, 0, "no socket was opened");
});

Deno.test("a failed load may be retried; an invalid server URL fails at creation", async () => {
  const rig = createFakeRealtimeRig();
  const { client, loads } = deferredOf(rig, true);
  await assertRejects(() => client.connect(), Error, "chunk lost");
  assertEquals(client.loaded, false);
  const connected = client.connect();
  await rig.clock.advance(0);
  await connected;
  assertEquals([loads(), client.status], [2, "connected"]);
  client.close();

  const invalid = assertThrows(() =>
    createDeferredRealtimeClient({ serverUrl: "ftp://example", accessToken: () => null })
  );
  assert(isToyArtError(invalid, "TAE8006"));
});
