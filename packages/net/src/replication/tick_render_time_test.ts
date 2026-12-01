/**
 * The render time of each Tick (M09 contract §10.7, NET-13): the Ticks of a Frame cover the time
 * the fixed-step accumulator owes, so a Remote Copy advances exactly one Tick of server time per
 * Tick and never moves back, whatever the Frame timing (`net.clock`, `net.interpolate`).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import { replicationOf } from "./replication_state.ts";
import {
  componentsOf,
  createReplicationTestGame,
  netTransformAt,
  testSnapshot,
  testSpawn,
  testUpdate,
} from "./testing_world.ts";
import {
  firstTickOffsetMs,
  followServerClock,
  SERVER_CLOCK_FOLLOW,
  SERVER_CLOCK_SNAP_MS,
} from "./tick_render_time.ts";

const DT = 1 / 60;

/** A Frame's time as `net.clock` reads it. */
function frame(realDelta: number, alpha: number, scale = 1, paused = false) {
  return { realDelta, alpha, scale, paused, fixedDelta: DT };
}

Deno.test("one Tick owed: the Tick ends at the Frame's time minus the leftover", () => {
  // Leftover 0.25 Tick from the previous Frame, plus one Frame of real time: 1 Tick, 0.25 left.
  assertAlmostEquals(firstTickOffsetMs(frame(DT, 0.25), 5), -0.25 * DT * 1000, 1e-9);
});

Deno.test("several Ticks owed: the first starts that many Ticks before the last", () => {
  // 0.5 + 2.75 = 3.25 Ticks: Ticks end at now − 2.25, − 1.25 and − 0.25 Ticks.
  assertAlmostEquals(firstTickOffsetMs(frame(2.75 * DT, 0.5), 5), -2.25 * DT * 1000, 1e-9);
});

Deno.test("Ticks beyond the catch-up limit are dropped before the Ticks that run", () => {
  // 20.5 Ticks owed, 5 run, 15 dropped: the 5 that run are the latest; the last ends at now − 0.5.
  assertAlmostEquals(firstTickOffsetMs(frame(20.5 * DT, 0), 5), -4.5 * DT * 1000, 1e-9);
});

Deno.test("after step(n) (alpha 1) nothing is left over in the accumulator", () => {
  assertAlmostEquals(firstTickOffsetMs(frame(1.5 * DT, 1), 5), -0.5 * DT * 1000, 1e-9);
});

Deno.test("step(n), a pause and a Frame without a due Tick anchor at the Frame's time", () => {
  assertEquals(firstTickOffsetMs(frame(0, 1), 5), 0);
  assertEquals(firstTickOffsetMs(frame(DT, 0, 1, true), 5), 0);
  assertEquals(firstTickOffsetMs(frame(0.5 * DT, 0.25), 5), 0);
});

Deno.test("the Frame's server time advances by real time and follows the estimate gradually", () => {
  assertEquals(followServerClock(NaN, 0.016, 5000), 5000); // the first Frame
  assertEquals(followServerClock(1000, 0, 5000), 5000); // step(n)
  assertEquals(followServerClock(1000, 0.016, 1016), 1016); // on the estimate
  // A Pong moved the estimate 30 ms forward: one tenth of the gap per Frame.
  assertAlmostEquals(followServerClock(1000, 0.016, 1046), 1016 + 30 * SERVER_CLOCK_FOLLOW, 1e-9);
  // Behind: never backwards.
  assertEquals(followServerClock(1000, 0.001, 1001 - 200), 1000);
  // Far off: snaps (forward), and never backwards.
  assertEquals(followServerClock(1000, 0.016, 1016 + SERVER_CLOCK_SNAP_MS + 1), 1267);
  assertEquals(followServerClock(1000, 0.016, 1016 - SERVER_CLOCK_SNAP_MS - 1), 1000);
});

Deno.test("a copy walking at constant speed never moves back under irregular Frames", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    // The Owner walks +x at 4 m/s; the server sends its state every 50 ms.
    const speed = 4;
    const xAt = (timeMs: number) => (timeMs - 1000) / 1000 * speed;
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        serverTimeMs: 1000,
        spawns: [testSpawn({
          netId: 4,
          transform: netTransformAt({ x: 0, y: 1, z: 0 }),
          velocity: { x: speed * 1000, y: 0, z: 0 },
        })],
      }),
    );
    // The server's states arrive as its clock passes them (the buffer keeps the latest 32).
    let nextStateMs = 1050;
    const deliverUpTo = (nowMs: number) => {
      for (; nextStateMs <= nowMs; nextStateMs += 50) {
        client.deliver(
          "Snapshot",
          testSnapshot({
            serverTimeMs: nextStateMs,
            updates: [
              testUpdate({
                netId: 4,
                transform: netTransformAt({ x: xAt(nextStateMs), y: 1, z: 0 }),
              }),
            ],
          }),
        );
      }
    };
    client.serverNowMs = 1200;
    deliverUpTo(client.serverNowMs);
    simulation.step(1); // spawns the copy (live after this Tick)
    simulation.step(1); // shows it at render time 1100
    const copy = replicationOf(world)!.entities()[0].entity!;
    const position = (componentsOf(world, copy).transform as { position: Vec3 }).position;
    // Frames of uneven length (ms), as a loaded page runs them: 0, 1, 2 or 3 Ticks each.
    const frames = [16.7, 16.7, 30, 5, 16, 40, 2, 16.7, 25, 9, 50, 3, 16.7, 33, 1, 18, 16.7];
    let previous = position.x;
    let ticksBefore = simulation.world.resource("time").tick;
    for (let round = 0; round < 4; round++) {
      for (const ms of frames) {
        client.serverNowMs += ms;
        deliverUpTo(client.serverNowMs);
        simulation.advance(ms / 1000);
        assert(
          position.x >= previous - 1e-9,
          `x went back from ${previous} to ${position.x} after a ${ms} ms Frame`,
        );
        const ticks = simulation.world.resource("time").tick;
        if (ticks > ticksBefore) {
          // The last Tick ends at the Frame's time minus the leftover: exactly the linear walk.
          const leftoverMs = simulation.world.resource("time").alpha * DT * 1000;
          assertAlmostEquals(position.x, xAt(client.serverNowMs - 100 - leftoverMs), 2e-3);
        }
        previous = position.x;
        ticksBefore = ticks;
      }
    }
  } finally {
    game.dispose();
  }
});

Deno.test("a noisy server clock estimate does not make a walking copy stutter", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    const speed = 4;
    const xAt = (timeMs: number) => (timeMs - 1000) / 1000 * speed;
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        serverTimeMs: 1000,
        spawns: [testSpawn({
          netId: 4,
          transform: netTransformAt({ x: 0, y: 1, z: 0 }),
          velocity: { x: speed * 1000, y: 0, z: 0 },
        })],
      }),
    );
    let serverMs = 1200;
    let nextStateMs = 1050;
    const deliverUpTo = (nowMs: number) => {
      for (; nextStateMs <= nowMs; nextStateMs += 50) {
        client.deliver(
          "Snapshot",
          testSnapshot({
            serverTimeMs: nextStateMs,
            updates: [
              testUpdate({
                netId: 4,
                transform: netTransformAt({ x: xAt(nextStateMs), y: 1, z: 0 }),
              }),
            ],
          }),
        );
      }
    };
    deliverUpTo(serverMs);
    client.serverNowMs = serverMs;
    simulation.step(1);
    simulation.step(1);
    const copy = replicationOf(world)!.entities()[0].entity!;
    const position = (componentsOf(world, copy).transform as { position: Vec3 }).position;
    // One Tick per Frame; the estimate is read up to 8 ms late, and a Pong moves it 30 ms forward.
    const lateness = [0, 8, 1, 6, 0, 3, 8, 2];
    const steps: number[] = [];
    let previous = position.x;
    for (let frameIndex = 0; frameIndex < 120; frameIndex++) {
      serverMs += DT * 1000;
      deliverUpTo(serverMs);
      const pong = frameIndex >= 60 ? 30 : 0;
      client.serverNowMs = serverMs + lateness[frameIndex % lateness.length] + pong;
      simulation.advance(DT);
      if (frameIndex > 0) steps.push(position.x - previous);
      previous = position.x;
    }
    const sorted = [...steps].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    assertAlmostEquals(median, speed * DT, 1e-3);
    assert(sorted[0] > 0, `the copy stood still or moved back (${sorted[0]})`);
    assert(sorted[sorted.length - 1] < 1.6 * median, `a step of ${sorted[sorted.length - 1]}`);
  } finally {
    game.dispose();
  }
});
