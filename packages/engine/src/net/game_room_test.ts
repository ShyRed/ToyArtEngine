/**
 * `game.room` (M09 §11.2, §11.3, §15.2 D): a headless Game with the fake Game server (HTTP) and the
 * fake realtime server auto-joins a Room; no server leaves it "offline"; and the room's rules
 * (rejoin after a missed resume, a full Room, a kick) run against the fake Room server with fake
 * timers.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import type { ToastOptions } from "@toyart/ui";
import { defineLevel } from "@toyart/world";
import { createFakeServer } from "@toyart/net/testing";
import { createFakeRealtimeServer } from "@toyart/net/testing";
import { createFakeRealtimeRig } from "@toyart/net/testing";
import { createGame } from "../create_game.ts";
import { platformerPlayer } from "../testing/test_levels.ts";
import { offlineGameRoom, RealtimeGameRoom, type ServerNotice } from "./game_room.ts";
import { installServerNoticeToasts } from "./server_notice_toasts.ts";
import { levelKeyOf, resolveMultiplayer } from "./realtime_options.ts";
import { parseNetFragment } from "./realtime_glue.ts";

/** A code Level with a Player Character; its Room key is "room-test". */
const ROOM_TEST = defineLevel({
  name: "roomTest",
  entities: [
    {
      transform: { position: { x: 0, y: -0.5, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 20, y: 1, z: 20 } } },
    },
    platformerPlayer(),
  ],
});

/** The fake Game server's fetch plus `/healthz` (the fake answers non-API paths with HTML). */
function withHealth(fetchFn: typeof fetch): typeof fetch {
  return (input, init) =>
    new URL(String(input)).pathname === "/healthz"
      ? Promise.resolve(Response.json({ status: "ok" }))
      : fetchFn(input, init);
}

/** Polls `condition` on macrotasks (real timers) until it holds or `limit` turns passed. */
async function until(condition: () => boolean, limit = 200): Promise<void> {
  for (let turn = 0; turn < limit && !condition(); turn++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert(condition(), "the condition never held");
}

Deno.test("levelKeyOf: Asset IDs pass, code Level names become kebab case", () => {
  assertEquals(levelKeyOf("level.tabletop"), "level.tabletop");
  assertEquals(levelKeyOf("platformerCourse"), "platformer-course");
  assertEquals(levelKeyOf("hello"), "hello");
  assertEquals(levelKeyOf(null), "");
  assertEquals(levelKeyOf("Über Level!"), "ber-level");
});

Deno.test("resolveMultiplayer: the Game wins key by key; headless defaults to off", () => {
  const resolved = resolveMultiplayer(
    { replicate: ["toyBadge"], remoteStrip: ["respawn"], join: "manual" },
    { join: "quick", encoding: "json" },
    "browser",
  );
  assertEquals(resolved.mode, "auto");
  assertEquals(resolved.join, "quick");
  assertEquals(resolved.encoding, "json");
  assertEquals(resolved.replicate, ["toyBadge"]);
  assertEquals(resolved.remoteStrip, ["respawn"]);
  assertEquals(resolveMultiplayer(undefined, undefined, "headless").mode, "off");
});

Deno.test("parseNetFragment reads #tab-guest and #join=CODE", () => {
  assertEquals(parseNetFragment(""), { tabGuest: false, joinCode: null });
  assertEquals(parseNetFragment("#tab-guest"), { tabGuest: true, joinCode: null });
  assertEquals(parseNetFragment("#tab-guest&join=ab2c"), { tabGuest: true, joinCode: "AB2C" });
  assertEquals(parseNetFragment("#join= "), { tabGuest: false, joinCode: null });
});

Deno.test("a headless Game with multiplayer auto signs in a guest, connects and quick joins its Level", async () => {
  const http = createFakeServer();
  const realtime = createFakeRealtimeServer();
  const game = createGame({
    headless: true,
    serverUrl: http.url,
    account: { enabled: true },
    net: { fetch: withHealth(http.fetch), webSocket: realtime.webSocket },
    multiplayer: { mode: "auto" },
    level: ROOM_TEST,
  });
  try {
    assertEquals(game.room.status, "idle");
    assert(game.registry.plugins().some((plugin) => plugin.name === "net"), "replication Plugin");
    await game.start();
    await game.loadAutomation();
    await until(() => game.room.info !== null);
    assertEquals(game.room.status, "connected");
    assertEquals(game.room.info?.level, "room-test");
    assertEquals(game.room.playerId, game.room.realtime?.room?.playerId);
    assert(game.net?.auth.account?.guest, "the engine signed in a guest");
    assertEquals(realtime.rooms.length, 1);
    const state = game.automation!.state().room;
    assertEquals(state.status, "connected");
    assertEquals(state.roomId, game.room.info?.roomId);
    // The own Player Character is registered and sent (owned update with the Level key).
    game.step(3);
    await until(() => realtime.receivedOf("OwnedUpdate").length > 0);
    assertEquals(realtime.receivedOf("OwnedUpdate")[0].entities[0].level, "room-test");
  } finally {
    game.stop();
  }
  assertEquals(game.room.realtime?.status, "closed", "stop() closes the connection");
});

Deno.test("no Game server: the room is offline and its methods reject with TAE8111", async () => {
  const game = createGame({
    headless: true,
    serverUrl: "http://localhost:1",
    account: { enabled: true },
    net: {
      fetch: () => Promise.reject(new TypeError("connection refused")),
      webSocket: createFakeRealtimeServer().webSocket,
    },
    multiplayer: { mode: "auto" },
    level: ROOM_TEST,
  });
  try {
    await game.start();
    await game.loadAutomation();
    await until(() => game.room.status === "offline");
    assertEquals(game.room.info, null);
    assertEquals(game.room.realtime, null, "no realtime client offline");
    const error = await assertRejects(() => game.room.quickJoin());
    assert(isToyArtError(error, "TAE8111"));
    assertEquals(game.automation!.state().room.status, "offline");
  } finally {
    game.stop();
  }
});

Deno.test("a server that answers the restore with 204 but /healthz with HTML is no Game server", async () => {
  // vite preview answers every POST with 204 and every GET with index.html.
  const requests: string[] = [];
  const previewFetch: typeof fetch = (input, init) => {
    const url = new URL(String(input));
    requests.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if ((init?.method ?? "GET") === "POST") {
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(
      new Response("<!doctype html><html></html>", { headers: { "content-type": "text/html" } }),
    );
  };
  const game = createGame({
    headless: true,
    serverUrl: "http://localhost:4173",
    account: { enabled: true },
    net: { fetch: previewFetch, webSocket: createFakeRealtimeServer().webSocket },
    multiplayer: { mode: "auto" },
    level: ROOM_TEST,
  });
  try {
    await game.start();
    await game.loadAutomation();
    await until(() => game.room.status === "offline");
    assertEquals(requests.includes("POST /api/auth/guest"), false, "no guest sign-in");
    assertEquals(requests.includes("GET /healthz"), true);
    assertEquals(game.room.realtime, null, "no realtime client offline");
  } finally {
    game.stop();
  }
});

Deno.test("multiplayer off (the headless default): no net Plugin, room offline", async () => {
  const game = createGame({ headless: true, level: ROOM_TEST });
  try {
    await game.start();
    await game.loadAutomation();
    assertEquals(game.room.status, "offline");
    assertEquals(game.room.realtime, null);
    assertEquals(game.registry.plugins().some((plugin) => plugin.name === "net"), false);
    const error = await assertRejects(() => game.room.list());
    assert(isToyArtError(error, "TAE8111"));
  } finally {
    game.stop();
  }
});

/** How many JoinRoom and QuickJoin requests the fake server received so far. */
function requestMark(rig: ReturnType<typeof createFakeRealtimeRig>) {
  return {
    joinRooms: rig.server.receivedOf("JoinRoom").length,
    quickJoins: rig.server.receivedOf("QuickJoin").length,
  };
}

/** The Room ids of the JoinRoom requests and the number of QuickJoins after `mark`. */
function requestsSince(
  rig: ReturnType<typeof createFakeRealtimeRig>,
  mark: ReturnType<typeof requestMark>,
) {
  return {
    joinRoomIds: rig.server.receivedOf("JoinRoom").slice(mark.joinRooms).map((join) => join.roomId),
    quickJoins: rig.server.receivedOf("QuickJoin").length - mark.quickJoins,
  };
}

/** A room over a rig client with fake timers (the Welcome handler joins; no begin()). */
function roomOver(
  rig: ReturnType<typeof createFakeRealtimeRig>,
  options: { readonly joinCode?: string; readonly joinCodeUsed?: () => void } = {},
) {
  const client = rig.client();
  const room = new RealtimeGameRoom({
    client,
    join: "quick",
    joinCode: options.joinCode ?? null,
    currentLevel: () => "level.room",
    joinCodeUsed: options.joinCodeUsed,
  });
  return { client, room };
}

Deno.test("a Welcome without resume after a missed grace window rejoins the same Room by id", async () => {
  const rig = createFakeRealtimeRig({ resumeGraceMs: 500 });
  const other = await rig.connected();
  const { client, room } = roomOver(rig);
  try {
    void client.connect();
    await rig.clock.advance(0);
    await rig.clock.advance(0);
    const first = room.info;
    assert(first !== null, "auto-joined");
    await other.joinRoom({ roomId: first.roomId }); // keeps the Room open
    const before = requestMark(rig);
    rig.server.dropAll();
    await rig.clock.advance(600);
    rig.server.tick(); // the grace window expires on the server
    await rig.clock.advance(2_000); // reconnect: Welcome resumed false, then the rejoin
    await rig.clock.advance(0);
    assertEquals(client.status, "connected");
    assertEquals(room.info?.roomId, first.roomId);
    assertEquals(requestsSince(rig, before), {
      joinRoomIds: [first.roomId],
      quickJoins: 0,
    }, "one JoinRoom by Room id, no QuickJoin");
  } finally {
    room.dispose();
    other.close();
  }
});

Deno.test("#join=CODE joins that Room; a full Room sets roomFull until Try again succeeds", async () => {
  const rig = createFakeRealtimeRig({ maxPlayers: 1 });
  const owner = await rig.connected();
  const joined = await owner.createRoom({ level: "level.room" });
  let used = 0;
  const { client, room } = roomOver(rig, {
    joinCode: joined.info.joinCode,
    joinCodeUsed: () => used++,
  });
  try {
    void client.connect();
    await rig.clock.advance(0);
    await rig.clock.advance(0);
    assertEquals(room.info, null);
    assertEquals(room.connectionState().roomFull, true);
    assertEquals(used, 0, "a full Room keeps join= in the fragment");
    await owner.leaveRoom();
    room.retryJoin();
    await rig.clock.advance(0);
    assertEquals(room.info?.roomId, joined.info.roomId);
    assertEquals(used, 1, "the join removes join= from the fragment (§11.3)");
    assertEquals(room.connectionState().roomFull, false);
  } finally {
    room.dispose();
    owner.close();
  }
});

Deno.test("#join=CODE of a Room that is gone falls back to a quick join of the current Level", async () => {
  const rig = createFakeRealtimeRig();
  let used = 0;
  const { client, room } = roomOver(rig, { joinCode: "ZZZZ", joinCodeUsed: () => used++ });
  try {
    void client.connect();
    await rig.clock.advance(0);
    await rig.clock.advance(0);
    await rig.clock.advance(0);
    assertEquals(rig.server.receivedOf("JoinRoom").map((join) => join.joinCode), ["ZZZZ"]);
    assertEquals(room.info?.level, "level.room");
    assertEquals(rig.server.receivedOf("QuickJoin").length, 1);
    assertEquals(used, 1, "a Room that is gone also removes join=");
    assertEquals(room.connectionState().roomFull, false);
  } finally {
    room.dispose();
  }
});

Deno.test("a kick closes the connection (TAE8106); Reconnect connects again and rejoins the Room", async () => {
  const rig = createFakeRealtimeRig();
  const { client, room } = roomOver(rig);
  try {
    void client.connect();
    await rig.clock.advance(0);
    await rig.clock.advance(0);
    const first = room.info;
    assert(first !== null);
    const stay = await rig.connected();
    await stay.joinRoom({ roomId: first.roomId });
    const before = requestMark(rig);
    rig.server.disconnect(room.playerId!, "kicked");
    await rig.clock.advance(0);
    assertEquals(room.status, "closed");
    assertEquals(room.connectionState().lastErrorCode, "TAE8106");
    assertEquals(room.connectionState().kickedReason, "kicked");
    room.reconnect();
    await rig.clock.advance(0);
    await rig.clock.advance(0);
    assertEquals(room.status, "connected");
    assertEquals(room.info?.roomId, first.roomId);
    assertEquals(requestsSince(rig, before), {
      joinRoomIds: [first.roomId],
      quickJoins: 0,
    }, "one JoinRoom by Room id, no QuickJoin");
    stay.close();
  } finally {
    room.dispose();
  }
});

Deno.test("a first Hello refused with serverFull keeps reconnecting; a later Welcome auto-joins", async () => {
  const http = createFakeServer();
  const realtime = createFakeRealtimeServer();
  realtime.refuse = "serverFull";
  const game = createGame({
    headless: true,
    serverUrl: http.url,
    account: { enabled: true },
    net: { fetch: withHealth(http.fetch), webSocket: realtime.webSocket },
    multiplayer: { mode: "auto" },
    level: ROOM_TEST,
  });
  try {
    await game.start();
    await game.loadAutomation();
    await until(() => game.room.status === "reconnecting");
    await new Promise((resolve) => setTimeout(resolve, 20)); // the rejected connect() settles
    assertEquals(game.room.status, "reconnecting", "a refusal after open is not offline");
    assert(game.room.realtime !== null);
    realtime.refuse = null;
    void game.room.realtime.connect().catch(() => {}); // "Retry now"
    await until(() => game.room.info !== null);
    assertEquals(game.room.status, "connected");
    assertEquals(game.room.info?.level, "room-test");
  } finally {
    game.stop();
  }
});

Deno.test("a first socket that never opens (a server without /ws) makes the room offline", async () => {
  const http = createFakeServer();
  const game = createGame({
    headless: true,
    serverUrl: http.url,
    account: { enabled: true },
    net: {
      fetch: withHealth(http.fetch),
      webSocket: () => {
        throw new Error("no /ws here");
      },
    },
    multiplayer: { mode: "auto" },
    level: ROOM_TEST,
  });
  try {
    await game.start();
    await game.loadAutomation();
    await until(() => game.room.status === "offline");
    assertEquals(game.room.realtime, null);
  } finally {
    game.stop();
  }
});

Deno.test("onNotice: each Server Notice reaches every listener until it unsubscribes", async () => {
  const rig = createFakeRealtimeRig();
  const { client, room } = roomOver(rig);
  const logs = captureLogs();
  try {
    void client.connect();
    await rig.clock.advance(0);
    const received: ServerNotice[] = [];
    const texts: string[] = [];
    room.onNotice(() => {
      throw new Error("a broken listener");
    });
    const stop = room.onNotice((notice) => received.push(notice));
    room.onNotice((notice) => texts.push(notice.text));
    const before = performance.now();
    rig.server.send(room.playerId!, { type: "ServerNotice", data: { text: "Restart at 22:00" } });
    await rig.clock.advance(0);
    assertEquals(received.map((notice) => notice.text), ["Restart at 22:00"]);
    assert(received[0].receivedAtMs >= before, "receivedAtMs is performance.now()");
    assertEquals(texts, ["Restart at 22:00"], "a throwing listener does not stop the others");
    assert(logs.records.some((record) => record.message.includes("onNotice listener threw")));
    stop();
    rig.server.send(room.playerId!, { type: "ServerNotice", data: { text: "again" } });
    await rig.clock.advance(0);
    assertEquals(received.length, 1, "unsubscribed");
    assertEquals(texts, ["Restart at 22:00", "again"]);
  } finally {
    logs.dispose();
    room.dispose();
  }
});

Deno.test("offlineGameRoom().onNotice returns a no-op unsubscribe", () => {
  const room = offlineGameRoom();
  const stop = room.onNotice(() => {
    throw new Error("never called");
  });
  stop();
  stop();
});

Deno.test("Server Notice toasts: 'toast' shows each notice's text, 'none' shows nothing", async () => {
  const rig = createFakeRealtimeRig();
  const { client, room } = roomOver(rig);
  try {
    void client.connect();
    await rig.clock.advance(0);
    const shown: ToastOptions[] = [];
    const toasts = { show: (options: ToastOptions) => (shown.push(options), null as never) };
    const stopToasts = installServerNoticeToasts(room, toasts, "toast");
    const stopNone = installServerNoticeToasts(room, toasts, "none");
    rig.server.send(room.playerId!, { type: "ServerNotice", data: { text: "Maintenance soon" } });
    await rig.clock.advance(0);
    assertEquals(shown, [{ text: "Maintenance soon" }], "one toast (kind info, polite)");
    stopToasts();
    stopNone();
    rig.server.send(room.playerId!, { type: "ServerNotice", data: { text: "later" } });
    await rig.clock.advance(0);
    assertEquals(shown.length, 1, "stopped");
  } finally {
    room.dispose();
  }
});

Deno.test("multiplayer.serverNotices: 'toast' by default, the Game's choice wins, headless never toasts", () => {
  assertEquals(resolveMultiplayer(undefined, undefined, "browser").serverNotices, "toast");
  assertEquals(
    resolveMultiplayer({ serverNotices: "toast" }, { serverNotices: "none" }, "browser")
      .serverNotices,
    "none",
  );
  assertEquals(
    resolveMultiplayer(undefined, { mode: "auto", serverNotices: "toast" }, "headless")
      .serverNotices,
    "none",
  );
});

Deno.test("connectionState().serverEngineVersion comes from the Welcome or the TAE8123 refusal", async () => {
  const welcomed = createFakeRealtimeRig({ engineVersion: "0.2.0" });
  const { client, room } = roomOver(welcomed);
  try {
    assertEquals(room.connectionState().serverEngineVersion, null, "before a Welcome");
    void client.connect();
    await welcomed.clock.advance(0);
    assertEquals(room.connectionState().serverEngineVersion, "0.2.0");
  } finally {
    room.dispose();
  }

  const refused = createFakeRealtimeRig({ engineVersion: "0.2.0" });
  const old = new RealtimeGameRoom({
    client: refused.client({ engineVersion: "0.1.0" }),
    join: "manual",
    joinCode: null,
    currentLevel: () => "level.room",
  });
  const logs = captureLogs();
  try {
    void old.realtime!.connect().catch(() => {});
    await refused.clock.advance(0);
    const state = old.connectionState();
    assertEquals([state.status, state.lastErrorCode], ["closed", "TAE8123"]);
    assertEquals(state.serverEngineVersion, "0.2.0");
  } finally {
    logs.dispose();
    old.dispose();
  }
});
