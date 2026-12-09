/**
 * The Snapshot backlog (M09 contract §10.5; M11 contract §16.1 note; M21 contract note "CI fix,
 * replication backlog"): while no Tick drains the queue it takes Snapshots for at most
 * `MAX_QUEUED_SNAPSHOT_SECONDS`; past that the next Tick drops the Remote Copies and resumes the
 * connection, and the full Snapshot of the resume brings them back at the latest state. While the
 * Game stops its Ticks on purpose (Edit Mode, a pause) every gap between Frames counts in full, so
 * an idle Edit Mode with one Frame a second resynchronizes after the cap too. A stall while Ticks
 * are due (a long main-thread task, `requestAnimationFrame` starved by a busy GPU, a hidden tab)
 * counts at most `BACKLOG_STALL_GAP_MS` per Frame, and the backlog is applied at the next Tick.
 * Neither counts a Level change's load. Only `MAX_BACKLOG_SNAPSHOT_SECONDS` of Snapshots bound the
 * queue then.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  BACKLOG_STALL_GAP_MS,
  MAX_BACKLOG_SNAPSHOT_SECONDS,
  MAX_QUEUED_SNAPSHOT_SECONDS,
} from "./replication_plugin.ts";
import { replicationStateOf } from "./replication_state.ts";
import { replicationOf } from "./replication_view.ts";
import type { FakeRealtimeClient } from "./testing_fake_client.ts";
import {
  createReplicationTestGame,
  netTransformAt,
  testSnapshot,
  testSpawn,
  testUpdate,
} from "./testing_world.ts";

/** Ms between two Snapshots at the fake's 20 Hz. */
const SNAPSHOT_INTERVAL_MS = 50;

/** Delivers delta Snapshot `i` (Net Id 3 at x = i); `gapMs` passes on the client clock first. */
function deliverUpdate(client: FakeRealtimeClient, i: number, gapMs: number): void {
  client.serverNowMs += gapMs;
  client.deliver(
    "Snapshot",
    testSnapshot({
      serverTick: 1 + i,
      serverTimeMs: 1000 + SNAPSHOT_INTERVAL_MS * i,
      updates: [testUpdate({ netId: 3, transform: netTransformAt({ x: i, y: 1, z: 0 }) })],
    }),
  );
}

Deno.test("Frames without Ticks past the time cap drop the backlog and resynchronize through a full Snapshot", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 }), testSpawn({ netId: 4 })] }),
    );
    simulation.step(1);
    assertEquals(replicationOf(world)!.remoteCount, 2);

    // Frames run without a Tick (Edit Mode, a pause) while the server keeps sending.
    for (let i = 1; i <= 100; i++) {
      client.serverNowMs += SNAPSHOT_INTERVAL_MS;
      client.deliver(
        "Snapshot",
        testSnapshot({
          serverTick: 1 + i,
          serverTimeMs: 1000 + SNAPSHOT_INTERVAL_MS * i,
          updates: [testUpdate({ netId: 3, transform: netTransformAt({ x: i, y: 1, z: 0 }) })],
          despawns: i === 60 ? [4] : [],
        }),
      );
      simulation.step(0);
    }
    const state = replicationStateOf(world)!;
    const cap = MAX_QUEUED_SNAPSHOT_SECONDS * client.welcome!.tickRateHz;
    assert(state.queue.length <= cap, `queue ${state.queue.length} > cap ${cap}`);
    assertEquals(state.needsResync, true);

    simulation.step(1);
    assertEquals(replicationOf(world)!.remoteCount, 0, "the unknown remote state is dropped");
    assertEquals(client.status, "reconnecting", "the connection resumes");
    assertEquals(state.needsResync, false);

    // The resume: a Welcome, then a full Snapshot at the latest state.
    client.connectNow();
    client.deliver(
      "Snapshot",
      testSnapshot({
        serverTick: 200,
        serverTimeMs: 7000,
        full: true,
        spawns: [testSpawn({ netId: 3, transform: netTransformAt({ x: 100, y: 1, z: 0 }) })],
      }),
    );
    simulation.step(1);
    const entities = replicationOf(world)!.entities();
    assertEquals(entities.map((entry) => entry.netId), [3]);
    assert(entities[0].entity !== null);
    assertEquals(entities[0].position.x, 100);
  } finally {
    game.dispose();
  }
});

Deno.test("a backlog handed over at once after a main-thread stall is applied, not resynchronized", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 })] }));
    simulation.step(1);
    deliverUpdate(client, 1, SNAPSHOT_INTERVAL_MS);

    // A 5 s stall (a Level load, shader compiles): then 5 s of Snapshots arrive in one burst,
    // twice the time cap's worth of Snapshots.
    const burst = 5_000 / SNAPSHOT_INTERVAL_MS;
    deliverUpdate(client, 2, 5_000);
    for (let i = 3; i <= burst; i++) deliverUpdate(client, i, 0);
    const state = replicationStateOf(world)!;
    assertEquals(state.needsResync, false, "a stall is not a page that stopped ticking");
    assertEquals(state.queuedSnapshots, burst);
    assert(
      state.backlogActiveMs <= SNAPSHOT_INTERVAL_MS + BACKLOG_STALL_GAP_MS,
      `the stall counted ${state.backlogActiveMs} ms`,
    );

    simulation.step(1);
    assertEquals(client.status, "connected", "the connection stays");
    assertEquals(state.queuedSnapshots, 0);
    const record = state.remotes.get(3)!;
    assert(record.entity !== null, "the Remote Copy stays");
    assertEquals(record.position.x, burst, "the latest Snapshot of the burst is applied");
  } finally {
    game.dispose();
  }
});

Deno.test("Snapshots that keep arriving while no Frame runs are applied at the next Tick", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 })] }));
    simulation.step(1);
    // requestAnimationFrame starved for 7 s (the GPU works through shader compiles and bakes) while
    // the message callbacks keep queueing Snapshots at the server's rate: no Frame, no Tick.
    const starved = 7_000 / SNAPSHOT_INTERVAL_MS;
    for (let i = 1; i <= starved; i++) deliverUpdate(client, i, SNAPSHOT_INTERVAL_MS);
    const state = replicationStateOf(world)!;
    assertEquals(state.needsResync, false, "a starved page is not a page that stopped ticking");
    assertEquals(state.queuedSnapshots, starved);

    simulation.step(1);
    assertEquals(client.status, "connected", "the connection stays");
    assertEquals(state.queuedSnapshots, 0);
    assertEquals(state.remotes.get(3)!.position.x, starved, "the latest Snapshot is applied");
  } finally {
    game.dispose();
  }
});

Deno.test("Frames far apart count at most the stall gap each towards the time cap", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 })] }));
    simulation.step(1);
    const state = replicationStateOf(world)!;
    // One Frame without a Tick per second, a Snapshot before each: each counts BACKLOG_STALL_GAP_MS.
    const frames = MAX_QUEUED_SNAPSHOT_SECONDS * 1000 / BACKLOG_STALL_GAP_MS;
    for (let i = 1; i <= frames; i++) {
      deliverUpdate(client, i, 1_000);
      simulation.step(0);
    }
    assertEquals(state.needsResync, false, `after ${frames} Frames`);
    assertEquals(state.backlogActiveMs, MAX_QUEUED_SNAPSHOT_SECONDS * 1000);
    deliverUpdate(client, frames + 1, 1_000);
    assertEquals(state.needsResync, true);
  } finally {
    game.dispose();
  }
});

/**
 * Runs Frames `frameGapMs` apart through `advance` (the browser loop's path) while the server keeps
 * sending, until `needsResync` or `limitMs`; returns the ms of Snapshots that passed.
 */
function framesUntilResync(
  game: Awaited<ReturnType<typeof createReplicationTestGame>>,
  frameGapMs: number,
  limitMs: number,
): number {
  const { world, client, simulation } = game;
  const state = replicationStateOf(world)!;
  let i = 0;
  for (let elapsed = 0; elapsed < limitMs && !state.needsResync;) {
    for (let sent = 0; sent < frameGapMs; sent += SNAPSHOT_INTERVAL_MS) {
      deliverUpdate(client, ++i, SNAPSHOT_INTERVAL_MS);
    }
    elapsed += frameGapMs;
    simulation.advance(frameGapMs / 1000);
  }
  return i * SNAPSHOT_INTERVAL_MS;
}

Deno.test("an idle Edit Mode (one Frame a second, Ticks held) resynchronizes after the time cap", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 })] }));
    simulation.step(1);
    simulation.advance(0);
    // Edit Mode holds the Ticks; with no activity the Frame Rate Cap works one Frame a second.
    world.resource("time").hold("editor");
    const waitedMs = framesUntilResync(game, 1_000, 2 * MAX_BACKLOG_SNAPSHOT_SECONDS * 1000);
    const state = replicationStateOf(world)!;
    assertEquals(state.needsResync, true);
    assert(
      waitedMs <= (MAX_QUEUED_SNAPSHOT_SECONDS + 1) * 1000,
      `resynchronized after ${waitedMs} ms of Snapshots, not the ${MAX_QUEUED_SNAPSHOT_SECONDS} s cap`,
    );
    assert(state.queuedSnapshots < MAX_BACKLOG_SNAPSHOT_SECONDS * client.welcome!.tickRateHz);
  } finally {
    game.dispose();
  }
});

Deno.test("a paused Game resynchronizes after the time cap however far apart its Frames run", async () => {
  for (const frameGapMs of [1000 / 30, 500]) {
    const game = await createReplicationTestGame();
    try {
      const { world, client, simulation } = game;
      client.enterRoom(1, 1);
      client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 })] }));
      simulation.step(1);
      simulation.advance(0);
      world.resource("time").pause();
      const waitedMs = framesUntilResync(
        game,
        frameGapMs,
        2 * MAX_BACKLOG_SNAPSHOT_SECONDS * 1000,
      );
      assertEquals(replicationStateOf(world)!.needsResync, true, `Frames ${frameGapMs} ms apart`);
      assert(
        waitedMs <= MAX_QUEUED_SNAPSHOT_SECONDS * 1000 + Math.max(frameGapMs, 100),
        `Frames ${frameGapMs} ms apart: resynchronized after ${waitedMs} ms of Snapshots`,
      );
    } finally {
      game.dispose();
    }
  }
});

Deno.test("a stall while Ticks are due counts at most the stall gap, then the backlog is applied", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 })] }));
    simulation.step(1);
    simulation.advance(0);
    // requestAnimationFrame starved for 5 s while the clock runs: the next Frame ticks and drains.
    const stalled = 5_000 / SNAPSHOT_INTERVAL_MS;
    for (let i = 1; i <= stalled; i++) deliverUpdate(client, i, SNAPSHOT_INTERVAL_MS);
    simulation.advance(0.25); // the browser loop caps the delta it passes
    const state = replicationStateOf(world)!;
    assertEquals(state.needsResync, false);
    assertEquals(state.queuedSnapshots, 0, "the Frame ticked and applied the backlog");
    assertEquals(state.remotes.get(3)!.position.x, stalled);
  } finally {
    game.dispose();
  }
});

Deno.test("a Level change's load holds Ticks without a resynchronization", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 })] }));
    simulation.step(1);
    client.deliver("LevelChange", {
      changeId: 1,
      level: "level.next",
      reason: "change",
      readyTimeoutMs: 30_000,
    });
    // The Level loads for 5 s (Frames, no Tick) while the page keeps receiving.
    const loading = 5_000 / SNAPSHOT_INTERVAL_MS;
    for (let i = 1; i <= loading; i++) {
      deliverUpdate(client, i, SNAPSHOT_INTERVAL_MS);
      simulation.step(0);
    }
    const state = replicationStateOf(world)!;
    assertEquals(state.needsResync, false, "a Level load is not a page that stopped ticking");
    assertEquals(state.queuedSnapshots, loading);

    simulation.step(1);
    assertEquals(client.status, "connected", "the connection stays through the change");
    assertEquals(state.queuedSnapshots, 0);
  } finally {
    game.dispose();
  }
});

Deno.test("the queue holds at most MAX_BACKLOG_SNAPSHOT_SECONDS of Snapshots however they arrive", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 })] }));
    simulation.step(1);
    const state = replicationStateOf(world)!;
    const cap = MAX_BACKLOG_SNAPSHOT_SECONDS * client.welcome!.tickRateHz;
    for (let i = 1; i <= cap; i++) deliverUpdate(client, i, 0);
    assertEquals(state.needsResync, false);
    assertEquals(state.queuedSnapshots, cap);
    deliverUpdate(client, cap + 1, 0);
    assertEquals(state.needsResync, true);
    assertEquals(state.queuedSnapshots, cap, "the Snapshot past the cap is dropped");

    simulation.step(1);
    assertEquals(client.status, "reconnecting", "the connection resumes for a full Snapshot");
  } finally {
    game.dispose();
  }
});
