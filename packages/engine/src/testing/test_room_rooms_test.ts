/**
 * M24 §6.4 (QA-25): the `rooms` checks that moved out of the browser, on `createTestRoom`:
 *
 * - Remote Copy interpolation: under 80 ms ± 20 ms one way on both links, B's copy of A never
 *   steps back while A walks right, and no step is far beyond the typical one.
 * - Prediction: under 120 ms one way and 5 % loss, A's own Player Character moves in the first
 *   Tick of its input and never steps back.
 * - Resume after a drop: `create_test_room_test.ts` ("dropConnection resumes as the same Player in
 *   the same Room"), plus here: B's copy of A keeps moving after A resumed.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { createTestRoom, type TestRoom } from "./create_test_room.ts";
import type { TestWorld } from "./create_test_world.ts";
import { remoteCopyOf, roomWorld, xOf } from "./test_room_fixtures.ts";

/** A step back of more than this is a step back (1 mm, as the e2e jitter check). */
const STEP_BACK_M = 0.001;
/** Server Ticks A walks in the interpolation check (2 s, as the e2e walk). */
const WALK_TICKS = 40;
/** Server Ticks of the interpolation delay (100 ms at 20 Hz). */
const INTERPOLATION_TICKS = 2;

/** B's copy of A, once B has it. */
async function copyOfA(room: TestRoom): Promise<EntityId> {
  const [a, b] = room.clients;
  for (let tick = 0; tick < 40; tick++) {
    const copy = remoteCopyOf(b, a.game.room.playerId!);
    if (copy !== null) return copy;
    await room.step(1);
  }
  throw new Error("B never got A's Remote Copy");
}

/** Holds `move` right on `client` for `ticks` server Ticks; returns `sample()` after each. */
async function walkRight(
  room: TestRoom,
  client: TestWorld,
  ticks: number,
  sample: () => number,
): Promise<number[]> {
  const samples: number[] = [];
  client.axis("move", 1, 0);
  for (let tick = 0; tick < ticks; tick++) {
    await room.step(1);
    samples.push(sample());
  }
  client.axis("move", 0, 0);
  return samples;
}

/** The indices where `samples` decreases by more than {@link STEP_BACK_M}. */
function stepBacks(samples: readonly number[]): number[] {
  const backs: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    if (samples[i] < samples[i - 1] - STEP_BACK_M) backs.push(i);
  }
  return backs;
}

Deno.test("rooms (moved): B's Remote Copy of A never steps back under 80 ms ± 20 ms", async () => {
  const room = await createTestRoom({
    world: roomWorld(),
    network: [{ latencyMs: 60, jitterMs: 40, seed: 1 }, { latencyMs: 60, jitterMs: 40, seed: 2 }],
  });
  try {
    const [a, b] = room.clients;
    const copy = await copyOfA(room);
    await room.step(30); // settle: clocks synced, both standing
    const own = a.player();
    const startX = xOf(a, own);
    const samples = await walkRight(room, a, WALK_TICKS, () => xOf(b, copy));
    // As in the e2e check: B shows A 100 ms (the interpolation delay) behind, so until then A was
    // still walking; the stop itself may settle back by the extrapolated distance.
    for (let tick = 0; tick < INTERPOLATION_TICKS; tick++) {
      await room.step(1);
      samples.push(xOf(b, copy));
    }
    const endX = xOf(a, own);
    assert(endX > startX + 3, `A walked right (from ${startX} to ${endX})`);
    assertEquals(stepBacks(samples), [], JSON.stringify(samples));
    const travelled = samples[samples.length - 1] - samples[0];
    assert(travelled > 3, `B saw A's copy move ${travelled} m`);
    const steps = samples.slice(1).map((x, i) => x - samples[i]).filter((step) => step > 0);
    const median = [...steps].sort((p, q) => p - q)[Math.floor(steps.length / 2)];
    assert(
      steps.slice(5).every((step) => step <= 3 * median + STEP_BACK_M),
      `a step beyond 3× the median ${median}: ${JSON.stringify(steps)}`,
    );
    await room.step(20);
    assert(Math.abs(xOf(b, copy) - endX) < 0.1, `B's copy ends where A stopped (${endX})`);
  } finally {
    await room.dispose();
  }
});

Deno.test("rooms (moved): A's own Player Character responds at once under 120 ms and 5 % loss", async () => {
  const room = await createTestRoom({ world: roomWorld() });
  try {
    const [a] = room.clients;
    room.setNetwork(0, { latencyMs: 120, lossPercent: 5 });
    await room.step(20); // the link is slow from here on; A stands still
    const own = a.player();
    const x0 = xOf(a, own);
    a.axis("move", 1, 0);
    await room.step(1); // 50 ms: no answer can come back within 240 ms of RTT
    assert(xOf(a, own) > x0, "predicted: moved before any server answer");
    const samples = await walkRight(room, a, 60, () => xOf(a, own));
    assertEquals(stepBacks(samples), [], JSON.stringify(samples));
    assert(samples[samples.length - 1] > x0 + 3, "kept walking");
    assertEquals(a.game.room.status, "connected");
  } finally {
    await room.dispose();
  }
});

Deno.test("rooms (moved): after a drop and resume B's copy of A follows A again", async () => {
  const room = await createTestRoom({ world: roomWorld() });
  try {
    const [a, b] = room.clients;
    const copy = await copyOfA(room);
    room.dropConnection(0);
    await room.step(30);
    assertEquals(a.game.room.status, "connected");
    const before = xOf(b, copy);
    await walkRight(room, a, 30, () => xOf(b, copy));
    await room.step(10);
    assertEquals(remoteCopyOf(b, a.game.room.playerId!), copy, "the same copy");
    assert(xOf(b, copy) > before + 2, `B's copy moved from ${before} to ${xOf(b, copy)}`);
  } finally {
    await room.dispose();
  }
});
