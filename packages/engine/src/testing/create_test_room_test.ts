/**
 * M24 §6.2 (QA-25): `createTestRoom` joins its clients to one Room on one fake clock, steps the
 * server and clients together, applies seeded network conditions per client, drops and resumes a
 * client, and reads no wall clock on the network path.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals, assertRejects, assertThrows } from "@std/assert";
import { createTestRoom } from "./create_test_room.ts";
import { remoteCopyOf, roomWorld } from "./test_room_fixtures.ts";

Deno.test("createTestRoom: the clients are separate Players in one Room when it resolves", async () => {
  const room = await createTestRoom({ clients: 3, world: roomWorld() });
  try {
    const [a, b, c] = room.clients;
    assertEquals(room.clients.length, 3);
    assertEquals(a.game.room.info?.roomId, b.game.room.info?.roomId);
    assertEquals(a.game.room.info?.roomId, c.game.room.info?.roomId);
    assertEquals(new Set(room.clients.map((client) => client.game.room.playerId)).size, 3);
    assertEquals(room.server.rooms.length, 1);
    await room.step(10);
    assert(remoteCopyOf(b, a.game.room.playerId!) !== null, "B has A's Remote Copy");
    assert(remoteCopyOf(a, b.game.room.playerId!) !== null, "A has B's Remote Copy");
  } finally {
    await room.dispose();
  }
});

Deno.test("createTestRoom: one server Tick steps every client by the Ticks that fit (60 Hz in 20 Hz)", async () => {
  const room = await createTestRoom({ world: roomWorld() });
  try {
    const ticks = room.clients.map((client) => client.game.time.tick);
    const serverTick = room.server.rooms[0].serverTick;
    await room.step(4);
    assertEquals(room.clients.map((client) => client.game.time.tick - ticks[0]), [12, 12]);
    assertEquals(room.server.rooms[0].serverTick, serverTick + 4);
    await room.step(0);
    assertEquals(room.server.rooms[0].serverTick, serverTick + 4);
  } finally {
    await room.dispose();
  }
});

Deno.test("createTestRoom: options are checked", async () => {
  await assertRejects(() => createTestRoom({ clients: 0 }), RangeError);
  await assertRejects(() => createTestRoom({ clients: 9 }), RangeError);
  await assertRejects(() => createTestRoom({ tickRateHz: 0 }), RangeError);
  const room = await createTestRoom({ clients: 1, world: roomWorld() });
  try {
    await assertRejects(() => room.step(-1), RangeError);
    assertThrows(() => room.setNetwork(1, { latencyMs: 10 }), RangeError);
    assertThrows(() => room.dropConnection(5), RangeError);
  } finally {
    await room.dispose();
  }
});

Deno.test("createTestRoom: network conditions go to each client's link, one or per client", async () => {
  const room = await createTestRoom({
    world: roomWorld(),
    network: [{ latencyMs: 40, seed: 5 }, { jitterMs: 10, lossPercent: 2 }],
  });
  try {
    const [a, b] = room.clients.map((client) => client.game.room.realtime!.simulation);
    assertEquals(a.settings, { latencyMs: 40, jitterMs: 0, lossPercent: 0 });
    assertEquals(b.settings, { latencyMs: 0, jitterMs: 10, lossPercent: 2 });
    room.setNetwork(0, { latencyMs: 120, lossPercent: 5 });
    assertEquals(a.settings, { latencyMs: 120, jitterMs: 0, lossPercent: 5 });
  } finally {
    await room.dispose();
  }
  const shared = await createTestRoom({ world: roomWorld(), network: { latencyMs: 25 } });
  try {
    for (const client of shared.clients) {
      assertEquals(client.game.room.realtime!.simulation.settings.latencyMs, 25);
    }
  } finally {
    await shared.dispose();
  }
});

Deno.test("createTestRoom: latency delays a client's messages on the shared clock", async () => {
  const room = await createTestRoom({ world: roomWorld(), network: [{}, { latencyMs: 200 }] });
  try {
    const [a, b] = room.clients;
    const snapshots = [0, 0];
    a.game.room.realtime!.on("Snapshot", () => snapshots[0]++);
    b.game.room.realtime!.on("Snapshot", () => snapshots[1]++);
    await room.step(3); // 150 ms: A got 3 Snapshots, B's first is still on its way
    assertEquals(snapshots, [3, 0]);
    await room.step(2); // 250 ms: B got the one sent at 50 ms
    assert(snapshots[1] >= 1 && snapshots[1] < snapshots[0], JSON.stringify(snapshots));
  } finally {
    await room.dispose();
  }
});

/** The wall-clock reads (stacks, up to 64 frames) made while `run` runs. */
async function wallClockReads(run: () => Promise<void>): Promise<string[]> {
  const reads: string[] = [];
  const performanceNow = performance.now;
  const dateNow = Date.now;
  const errors = Error as unknown as { stackTraceLimit: number }; // V8's stack depth
  const stackTraceLimit = errors.stackTraceLimit;
  errors.stackTraceLimit = 64;
  performance.now = () => {
    reads.push(new Error("performance.now").stack ?? "");
    return performanceNow.call(performance);
  };
  Date.now = () => {
    reads.push(new Error("Date.now").stack ?? "");
    return dateNow();
  };
  try {
    await run();
  } finally {
    performance.now = performanceNow;
    Date.now = dateNow;
    errors.stackTraceLimit = stackTraceLimit;
  }
  return reads;
}

/** Code on the network path: the net package, the engine's net glue and the Test Room itself. */
const NETWORK_PATH = /packages[\\/]net[\\/]|engine[\\/]src[\\/]net[\\/]|create_test_room/;

/**
 * Where a caller chain stops being the reader's: the Tick driver (the loop running Systems) and
 * the physics step, whose timing and profiling reads are diagnostics. Everything below them (the
 * Test Room stepping the Game) only drives the Tick.
 */
const TICK_DRIVER = /packages[\\/]core[\\/]src[\\/](loop|profiling)[\\/]|packages[\\/]physics[\\/]/;

/**
 * True when network-path code made the read: a {@link NETWORK_PATH} frame comes before any
 * {@link TICK_DRIVER} frame, below the trap. Every frame counts, so a read through a helper in
 * another package (or a library) is still the network path's.
 */
function readByNetworkPath(stack: string): boolean {
  for (const frame of stack.split("\n").slice(2)) {
    if (TICK_DRIVER.test(frame)) return false;
    if (NETWORK_PATH.test(frame)) return true;
  }
  return false;
}

Deno.test("readByNetworkPath: direct and indirect network readers; Tick-driven diagnostics", () => {
  const trap = "Error: Date.now\n    at Date.now (file:///r/packages/engine/src/testing/t.ts:1:1)";
  const at = (path: string) => `\n    at f (file:///r/packages/${path}:1:1)`;
  assert(readByNetworkPath(trap + at("net/src/session.ts")), "direct");
  assert(readByNetworkPath(trap + at("core/src/math/clock.ts") + at("net/src/session.ts")));
  assert(
    !readByNetworkPath(
      trap + at("physics/src/backend/rapier_backend.ts") + at("core/src/loop/simulation.ts") +
        at("engine/src/testing/create_test_room.ts"),
    ),
  );
  assert(
    readByNetworkPath(
      trap + at("engine/src/net/realtime_glue.ts") + at("core/src/loop/simulation.ts"),
    ),
    "a network System",
  );
});

Deno.test("createTestRoom: nothing on the network path reads performance.now() or Date.now()", async () => {
  const room = await createTestRoom({
    world: roomWorld(),
    network: { latencyMs: 30, jitterMs: 20 },
  });
  try {
    const [a] = room.clients;
    const reads = await wallClockReads(async () => {
      a.axis("move", 1, 0);
      await room.step(20);
      room.dropConnection(0);
      await room.step(40);
      a.axis("move", 0, 0);
      await room.step(5);
    });
    assertEquals(a.game.room.status, "connected", "the drop resumed while trapped");
    assert(reads.length > 0, "the trap sees reads (physics step timing, profiling)");
    // Physics step timing and profiling under the Tick driver are diagnostics. Clocks captured by
    // reference before the trap are not seen here: the Test Room passes its fake clock instead
    // (realtime client, deferred client and HTTP session; net_glue_test.ts).
    const network = reads.filter(readByNetworkPath);
    assertEquals(network, [], `${network.length} wall-clock reads on the network path`);
  } finally {
    await room.dispose();
  }
});

Deno.test("createTestRoom: dropConnection resumes as the same Player in the same Room", async () => {
  const room = await createTestRoom({ world: roomWorld() });
  try {
    const [a] = room.clients;
    const before = { playerId: a.game.room.playerId, roomId: a.game.room.info?.roomId };
    room.dropConnection(0);
    await room.step(1);
    assertNotEquals(a.game.room.status, "connected");
    await room.step(30); // the first reconnect delay is 1 s (20 Ticks)
    assertEquals(a.game.room.status, "connected");
    assertEquals(
      { playerId: a.game.room.playerId, roomId: a.game.room.info?.roomId },
      before,
    );
  } finally {
    await room.dispose();
  }
});
