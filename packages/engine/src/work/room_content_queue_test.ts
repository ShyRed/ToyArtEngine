/**
 * The `room-content` Work Queue (M23 contract §3.3): pending from a join start until the join's
 * first Snapshot is applied (and, in an Open World Room, the simulate ring's Critical Data is
 * there); a failed or cancelled join completes it; a Game without a Game server never waits on it.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import "../../mod.ts"; // the Component and Resource declarations of the engine
import { createSimulation } from "@toyart/core";
import { createFakeRealtimeServer, createFakeServer } from "@toyart/net/testing";
import { defineLevel } from "@toyart/world";
import { createGame } from "../create_game.ts";
import { platformerPlayer } from "../testing/test_levels.ts";
import { chunkRecordOf, openWorldRuntimeOf } from "../open_world/open_world_runtime.ts";
import type { OpenWorldLink } from "../open_world/open_world_sources.ts";
import { useOpenWorldSources } from "../open_world/open_world_sources.ts";
import {
  ROOM_CONTENT_QUEUE,
  RoomContentQueue,
  type RoomContentSources,
  simulateRingHasCriticalData,
} from "./room_content_queue.ts";

/** Sources a test moves by hand. */
function fakeSources(): RoomContentSources & { applied: number; openWorld: boolean } {
  return {
    applied: 0,
    openWorld: true,
    snapshotsApplied() {
      return this.applied;
    },
    openWorldReady() {
      return this.openWorld;
    },
  };
}

/** Lets timers and promise callbacks run. */
const pause = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

Deno.test("room-content is idle until a join starts, then pending until a Snapshot is applied", () => {
  const sources = fakeSources();
  sources.applied = 3; // Snapshots of an earlier Room
  const queue = new RoomContentQueue(sources);
  assertEquals(queue.name, ROOM_CONTENT_QUEUE);
  assertEquals(
    [queue.pending(), queue.completed()],
    [0, 0],
    "no join, no Game server: never pending",
  );
  queue.joinStarted();
  assertEquals(queue.pending(), 1, "the earlier Room's Snapshots do not count");
  sources.applied = 4;
  assertEquals([queue.pending(), queue.completed()], [0, 1]);
  assertEquals(queue.pending(), 0, "stays idle");
});

Deno.test("room-content: an Open World Room waits for the simulate ring after the Snapshot", () => {
  const sources = fakeSources();
  sources.openWorld = false;
  const queue = new RoomContentQueue(sources);
  queue.joinStarted();
  sources.applied = 1;
  assertEquals(queue.pending(), 1, "the simulate ring has no Critical Data yet");
  sources.openWorld = true;
  assertEquals([queue.pending(), queue.completed()], [0, 1]);
});

Deno.test("room-content: a failed or cancelled join completes it; a newer join moves the baseline", () => {
  const sources = fakeSources();
  const queue = new RoomContentQueue(sources);
  queue.joinStarted();
  queue.joinEnded();
  assertEquals([queue.pending(), queue.completed()], [0, 1], "failed joins count as finished");
  queue.joinEnded();
  assertEquals(queue.completed(), 1, "ending no join changes nothing");
  queue.joinStarted();
  sources.applied = 1;
  queue.joinStarted(); // a Level change after the first Snapshot: wait for the new Level's
  assertEquals(queue.pending(), 1);
  sources.applied = 2;
  assertEquals([queue.pending(), queue.completed()], [0, 2]);
});

Deno.test("room-content: whenIdle resolves at once when idle, on a failed join, and by its poll", async () => {
  const sources = fakeSources();
  const queue = new RoomContentQueue(sources, 1);
  await queue.whenIdle();
  queue.joinStarted();
  let idle = false;
  const failed = queue.whenIdle().then(() => idle = true);
  await pause();
  assertEquals(idle, false);
  queue.joinEnded();
  await failed;
  queue.joinStarted();
  idle = false;
  const arrived = queue.whenIdle().then(() => idle = true);
  sources.applied = 1; // nobody reads pending(): the poll finds it
  await arrived;
  assertEquals([idle, queue.completed()], [true, 2]);
  queue.joinStarted();
  const disposed = queue.whenIdle();
  queue.dispose(); // the Game stops: no waiter and no poll timer outlive it
  await disposed;
  assertEquals(queue.pending(), 0);
});

/** An Open World link that reports `info` (null: not an Open World Room). */
function linkWith(info: object | null): OpenWorldLink {
  return { info } as unknown as OpenWorldLink;
}

Deno.test("simulateRingHasCriticalData: every simulate Chunk holds data, outside Open Worlds always", () => {
  const simulation = createSimulation();
  const world = simulation.world;
  try {
    useOpenWorldSources(world, { link: () => null });
    assertEquals(simulateRingHasCriticalData(world), true, "no realtime link");
    useOpenWorldSources(world, { link: () => linkWith(null) });
    assertEquals(simulateRingHasCriticalData(world), true, "a Room that is no Open World");
    useOpenWorldSources(world, { link: () => linkWith({}) });
    const runtime = openWorldRuntimeOf(world);
    assertEquals(simulateRingHasCriticalData(world), false, "not activated yet");
    runtime.active = true;
    assertEquals(simulateRingHasCriticalData(world), false, "no simulate ring yet");
    const home = chunkRecordOf(runtime, { x: 0, z: 0 });
    const next = chunkRecordOf(runtime, { x: 1, z: 0 });
    const far = chunkRecordOf(runtime, { x: 3, z: 0 });
    home.desired = "simulate";
    next.desired = "simulate";
    far.desired = "render"; // only the simulate ring counts
    home.data = "full";
    next.data = "requested";
    assertEquals(simulateRingHasCriticalData(world), false);
    next.data = "refused"; // outside the Game World: nothing will arrive
    assertEquals(simulateRingHasCriticalData(world), true);
  } finally {
    simulation.dispose();
  }
});

/** A code Level with a Player Character; its Room key is "room-content". */
const ROOM_CONTENT = defineLevel({
  name: "roomContent",
  entities: [
    {
      transform: { position: { x: 0, y: -0.5, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 20, y: 1, z: 20 } } },
    },
    platformerPlayer(),
  ],
});

/** Polls `condition` on macrotasks until it holds or `limit` turns passed. */
async function until(condition: () => boolean, limit = 200): Promise<void> {
  for (let turn = 0; turn < limit && !condition(); turn++) await pause(5);
  assert(condition(), "the condition never held");
}

Deno.test("an auto-joining Game is pending in room-content from start() until its first Snapshot", async () => {
  const http = createFakeServer();
  const realtime = createFakeRealtimeServer();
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
    level: ROOM_CONTENT,
  });
  try {
    const queue = game.work.list().find((item) => item.name === ROOM_CONTENT_QUEUE);
    assert(queue !== undefined, "registered with the realtime glue");
    assertEquals(queue.pending(), 0, "before start()");
    await game.start();
    assertEquals(queue.pending(), 1, "joining from the end of start()");
    await until(() => game.room.info !== null);
    assertEquals(queue.pending(), 1, "joined, but no Snapshot applied yet");
    realtime.tick(); // the Room sends its Snapshot
    await until(() => {
      game.step(1); // the net receive System applies it
      return queue.pending() === 0;
    });
    assertEquals(queue.completed(), 1);
  } finally {
    game.stop();
  }
});

Deno.test("without a Game server room-content completes once the room goes offline", async () => {
  const game = createGame({
    headless: true,
    serverUrl: "http://localhost:1",
    account: { enabled: true },
    net: {
      fetch: () => Promise.reject(new TypeError("connection refused")),
      webSocket: createFakeRealtimeServer().webSocket,
    },
    multiplayer: { mode: "auto" },
    level: ROOM_CONTENT,
  });
  try {
    await game.start();
    const report = await game.work.settle({ queues: [ROOM_CONTENT_QUEUE], timeoutMs: 5_000 });
    assertEquals(report.settled, true);
    assertEquals(game.room.status, "offline");
    const queue = game.work.list().find((item) => item.name === ROOM_CONTENT_QUEUE)!;
    assertEquals([queue.pending(), queue.completed()], [0, 1], "the failed join counts");
  } finally {
    game.stop();
  }
});

Deno.test("a Game without realtime has no room-content queue", async () => {
  const game = createGame({ headless: true, level: ROOM_CONTENT });
  try {
    await game.start();
    assert(!game.work.list().some((item) => item.name === ROOM_CONTENT_QUEUE));
  } finally {
    game.stop();
  }
});
