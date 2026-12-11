/**
 * The `room-content` Work Queue (M23 contract §3.3) in a headless Game against the fake Game
 * server: the joins of `game.room` (`create`, `join`, `quickJoin`), `leave()` ending a pending
 * join, a Room switch whose old Room keeps sending Snapshots, a server-driven Level change whose
 * waiting phase sends Snapshots, a refused handshake and a sign-out during a join; and the join
 * events of the engine's own join whose Room is gone (the fallback quick join).
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import "../../mod.ts"; // the Component and Resource declarations of the engine
import { captureLogs, type WorkQueue } from "@toyart/core";
import {
  createFakeRealtimeRig,
  createFakeRealtimeServer,
  createFakeServer,
  type FakeRealtimeServerOptions,
} from "@toyart/net/testing";
import { defineLevel } from "@toyart/world";
import { createGame } from "../create_game.ts";
import type { Game } from "../game.ts";
import { RealtimeGameRoom } from "../net/game_room.ts";
import { platformerPlayer } from "../testing/test_levels.ts";
import { ROOM_CONTENT_QUEUE } from "./room_content_queue.ts";

/** A code Level with a Player Character; its Room key is "room-joins". */
const ROOM_JOINS = defineLevel({
  name: "roomJoins",
  entities: [
    {
      transform: { position: { x: 0, y: -0.5, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 20, y: 1, z: 20 } } },
    },
    platformerPlayer(),
  ],
});

/** Lets timers and promise callbacks run. */
const pause = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `condition` on macrotasks until it holds or `limit` turns passed. */
async function until(condition: () => boolean, limit = 200): Promise<void> {
  for (let turn = 0; turn < limit && !condition(); turn++) await pause(5);
  assert(condition(), "the condition never held");
}

/** An auto-joining headless Game over the fake HTTP and realtime servers. */
function joiningGame(realtimeOptions: FakeRealtimeServerOptions = {}) {
  const http = createFakeServer();
  const realtime = createFakeRealtimeServer(realtimeOptions);
  const fetchWithHealth: typeof fetch = (input, init) =>
    new URL(String(input)).pathname === "/healthz"
      ? Promise.resolve(Response.json({ status: "ok" }))
      : http.fetch(input, init);
  const game = createGame({
    headless: true,
    serverUrl: http.url,
    account: { enabled: true },
    net: { fetch: fetchWithHealth, webSocket: realtime.webSocket },
    multiplayer: { mode: "auto" },
    level: ROOM_JOINS,
    levels: { roomJoins: ROOM_JOINS }, // a server-driven Level change may name it
  });
  const queue = game.work.list().find((item) => item.name === ROOM_CONTENT_QUEUE);
  assert(queue !== undefined, "registered with the realtime glue");
  return { game, realtime, queue };
}

/** Steps the Game (the net receive System applies what arrived) until the queue is idle. */
async function stepUntilIdle(game: Game, queue: WorkQueue): Promise<void> {
  await until(() => {
    game.step(1);
    return queue.pending() === 0;
  });
}

/** Starts the Game and finishes its auto-join (one Snapshot applied). */
async function autoJoined(game: Game, realtime: ReturnType<typeof createFakeRealtimeServer>) {
  await game.start();
  await until(() => game.room.info !== null);
  realtime.tick();
  const queue = game.work.list().find((item: WorkQueue) => item.name === ROOM_CONTENT_QUEUE)!;
  await stepUntilIdle(game, queue);
  assertEquals(queue.completed(), 1, "the auto-join");
}

/** Lets messages arrive and the Game apply them for a few Frames. */
async function stepAFew(game: Game): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await pause(1);
    game.step(1);
  }
}

Deno.test("room-content: a Room switch waits for the new Room's Snapshot, not the old Room's", async () => {
  const { game, realtime, queue } = joiningGame();
  try {
    await autoJoined(game, realtime);
    const first = game.room.info!.roomId;
    // Room A's Snapshot arrives after the request went out, before Room B's RoomJoined.
    realtime.intercept = (_connection, message) => {
      if (message.type === "CreateRoom") realtime.tick();
    };
    const created = await game.room.create();
    realtime.intercept = null;
    assert(created.roomId !== first, "a new Room");
    await stepAFew(game);
    assertEquals(queue.pending(), 1, "Room A's Snapshot is no content of Room B");
    realtime.tick(); // Room B's first Snapshot
    await stepUntilIdle(game, queue);
    assertEquals(queue.completed(), 2);
    await game.room.quickJoin();
    assertEquals(queue.pending(), 1, "quickJoin starts a join too");
    realtime.tick();
    await stepUntilIdle(game, queue);
    assertEquals(queue.completed(), 3);
  } finally {
    game.stop();
  }
});

Deno.test("room-content: leave() cancels a pending join; a refused join ends it", async () => {
  const { game, realtime, queue } = joiningGame();
  try {
    await autoJoined(game, realtime);
    await game.room.create();
    assertEquals(queue.pending(), 1, "no Snapshot of the new Room yet");
    await game.room.leave();
    assertEquals([queue.pending(), queue.completed()], [0, 2], "the cancelled join counts");
    await assertRejects(() => game.room.join({ joinCode: "ZZZZ" }));
    assertEquals([queue.pending(), queue.completed()], [0, 3], "the refused join counts");
  } finally {
    game.stop();
  }
});

Deno.test("room-content: a Level change ignores the waiting phase's Snapshots until LevelStart", async () => {
  const { game, realtime, queue } = joiningGame();
  try {
    await autoJoined(game, realtime);
    const room = realtime.room(game.room.info!.roomId)!;
    let readied = false;
    realtime.intercept = (_connection, message) => {
      if (message.type !== "LevelReady") return;
      readied = true;
      return true; // the server waits (another Player still loads): no LevelStart yet
    };
    const changeId = realtime.authority.changeLevel(room, room.level);
    await until(() => {
      game.step(1);
      return readied;
    });
    assertEquals(queue.pending(), 1, "pending from LevelChange");
    realtime.tick(); // the server keeps sending Snapshots while it waits
    await stepAFew(game);
    assertEquals(queue.pending(), 1, "a waiting-phase Snapshot is not the new Level's");
    realtime.intercept = null;
    const playerId = game.room.playerId!;
    room.levelChanging = false;
    realtime.send(playerId, {
      type: "LevelStart",
      data: {
        changeId,
        level: room.level,
        worldId: room.worldId,
        spawn: room.spawnPoint === null ? null : { ...room.spawnPoint },
        serverTick: room.serverTick,
      },
    });
    await stepAFew(game);
    assertEquals(queue.pending(), 1, "LevelStart processed, no Snapshot after it yet");
    realtime.tick();
    await stepUntilIdle(game, queue);
    assertEquals(queue.completed(), 2);
  } finally {
    game.stop();
  }
});

Deno.test("room-content: a handshake refused for another engine version ends the join", async () => {
  const logs = captureLogs(); // the refusal's error stays off the console
  const { game, queue } = joiningGame({ engineVersion: "999.0.0" });
  try {
    await game.start();
    const report = await game.work.settle({ queues: [ROOM_CONTENT_QUEUE], timeoutMs: 5_000 });
    assertEquals(report.settled, true);
    assertEquals(game.room.status, "closed");
    assertEquals([queue.pending(), queue.completed()], [0, 1]);
  } finally {
    game.stop();
    logs.dispose();
  }
});

Deno.test("room-content: signing out during a join cancels it", async () => {
  const { game, realtime, queue } = joiningGame();
  try {
    let asked = false;
    realtime.intercept = (_connection, message) => {
      if (message.type === "QuickJoin") asked = true;
      return message.type === "QuickJoin"; // the join never answers
    };
    await game.start();
    await until(() => asked);
    assertEquals(queue.pending(), 1);
    await game.net!.auth.logout();
    assertEquals([queue.pending(), queue.completed()], [0, 1]);
  } finally {
    realtime.intercept = null;
    game.stop();
  }
});

Deno.test("room-content: the engine's join of a Room that is gone stays one join into its quick join", async () => {
  const rig = createFakeRealtimeRig();
  const client = rig.client();
  const room = new RealtimeGameRoom({
    client,
    join: "quick",
    joinCode: "ZZZZ",
    currentLevel: () => "level.room",
  });
  const events: string[] = [];
  room.setContentQueue({
    joinStarted: () => events.push("started"),
    joinEnded: () => events.push("ended"),
  });
  try {
    void client.connect();
    await rig.clock.advance(0);
    await rig.clock.advance(0);
    await rig.clock.advance(0);
    assertEquals(room.info?.level, "level.room", "the fallback quick join");
    assertEquals(
      events,
      ["started", "started"],
      "the notFound join is not ended: its fallback goes on",
    );
  } finally {
    room.dispose();
  }
});
