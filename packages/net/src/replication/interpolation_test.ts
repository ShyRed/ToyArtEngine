/**
 * Interpolation (M09 contract §10.7, NET-13, §15.2 C2): the buffer interpolates between the
 * bracketing states, extrapolates by velocity up to the limit then holds, holds the oldest before
 * it, keeps 32 states, and starts motion after an idle gap where it really started; `net.clock`
 * and `net.interpolate` show Remote Copies 100 ms behind the estimated server time, advancing
 * with the Ticks of a Frame.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { type Quat, quat, type Vec3 } from "@toyart/core";
import { InterpolationBuffer } from "./interpolation_buffer.ts";
import { replicationOf } from "./replication_view.ts";
import {
  componentsOf,
  createReplicationTestGame,
  netTransformAt,
  testSnapshot,
  testSpawn,
  testUpdate,
} from "./testing_world.ts";

const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };
const STILL: Vec3 = { x: 0, y: 0, z: 0 };

function at(x: number): Vec3 {
  return { x, y: 0, z: 0 };
}

function sampleX(buffer: InterpolationBuffer, timeMs: number, limitMs = 250): number {
  const position = { x: NaN, y: NaN, z: NaN };
  buffer.sample(timeMs, limitMs, position, { x: 0, y: 0, z: 0, w: 1 });
  return position.x;
}

Deno.test("an empty buffer samples nothing", () => {
  const buffer = new InterpolationBuffer();
  const position = { x: 7, y: 7, z: 7 };
  assertEquals(buffer.sample(0, 250, position, { x: 0, y: 0, z: 0, w: 1 }), false);
  assertEquals(position, { x: 7, y: 7, z: 7 });
});

Deno.test("bracketing states interpolate position and slerp rotation", () => {
  const buffer = new InterpolationBuffer();
  const turned = quat.fromYaw({ x: 0, y: 0, z: 0, w: 1 }, Math.PI / 2);
  buffer.push(1000, at(0), IDENTITY, STILL);
  buffer.push(1050, at(1), turned, STILL);
  buffer.push(1100, at(3), turned, STILL);
  const position = { x: 0, y: 0, z: 0 };
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  buffer.sample(1025, 250, position, rotation);
  assertAlmostEquals(position.x, 0.5, 1e-9);
  assertAlmostEquals(quat.yawOf(rotation), Math.PI / 4, 1e-9);
  assertAlmostEquals(sampleX(buffer, 1075), 2, 1e-9);
});

Deno.test("past the newest state: extrapolate by velocity up to the limit, then hold", () => {
  const buffer = new InterpolationBuffer();
  buffer.push(1000, at(0), IDENTITY, STILL);
  buffer.push(1050, at(1), IDENTITY, { x: 20, y: 0, z: 0 });
  assertAlmostEquals(sampleX(buffer, 1100), 2, 1e-9); // 50 ms at 20 m/s
  assertAlmostEquals(sampleX(buffer, 1300), 6, 1e-9); // capped at 250 ms
  assertAlmostEquals(sampleX(buffer, 5000), 6, 1e-9);
  assertAlmostEquals(sampleX(buffer, 1100, 0), 1, 1e-9);
});

Deno.test("before the oldest state: hold the oldest", () => {
  const buffer = new InterpolationBuffer();
  buffer.push(1000, at(4), IDENTITY, { x: 9, y: 0, z: 0 });
  buffer.push(1050, at(5), IDENTITY, STILL);
  assertEquals(sampleX(buffer, 0), 4);
});

Deno.test("the buffer keeps the newest 32 states and ignores older times", () => {
  const buffer = new InterpolationBuffer();
  for (let i = 0; i < 40; i++) buffer.push(1000 + i * 50, at(i), IDENTITY, STILL);
  assertEquals(buffer.size, 32);
  assertEquals(sampleX(buffer, 0), 8, "the oldest kept is state 8");
  buffer.push(1000, at(-1), IDENTITY, STILL);
  assertEquals(buffer.size, 32);
  buffer.push(buffer.newestTimeMs, at(100), IDENTITY, STILL);
  assertEquals(sampleX(buffer, buffer.newestTimeMs), 100, "an equal time replaces the newest");
});

Deno.test("after an idle gap the motion starts where it really started", () => {
  const buffer = new InterpolationBuffer();
  buffer.push(1000, at(0), IDENTITY, { x: 0, y: 0, z: 0 });
  buffer.push(3000, at(1), IDENTITY, STILL, 75);
  assertEquals(sampleX(buffer, 2000), 0, "standing still until 2925 ms");
  assertAlmostEquals(sampleX(buffer, 2962.5), 0.5, 1e-9);
});

Deno.test("Remote Copies are shown at server time − 100 ms, advancing with the Frame's Ticks", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        serverTimeMs: 1000,
        spawns: [testSpawn({ netId: 4, transform: netTransformAt({ x: 0, y: 1, z: 0 }) })],
      }),
    );
    client.deliver(
      "Snapshot",
      testSnapshot({
        serverTimeMs: 1050,
        updates: [testUpdate({ netId: 4, transform: netTransformAt({ x: 1, y: 1, z: 0 }) })],
      }),
    );
    client.serverNowMs = 1100;
    assertEquals(replicationOf(world)!.snapshotsApplied, 0, "queued, not applied yet");
    simulation.step(1); // spawns the copy (live after this Tick)
    assertEquals(replicationOf(world)!.snapshotsApplied, 2, "M23 §3.3: both applied in the Tick");
    const copy = replicationOf(world)!.entities()[0].entity!;
    client.serverNowMs = 1125; // render time 1025: halfway
    simulation.step(1);
    const position = (componentsOf(world, copy).transform as { position: Vec3 }).position;
    assertAlmostEquals(position.x, 0.5, 1e-6);
    // Three Ticks in one Frame: the last one shows 1005 + 2 × 16.67 ms.
    client.serverNowMs = 1105;
    simulation.step(3);
    assertAlmostEquals(position.x, (5 + 2 * 1000 / 60) / 50, 1e-6);
    const time = world.resource("netTime");
    assertEquals([time.serverNowMs, time.renderTimeMs, time.connected], [1105, 1005, true]);
  } finally {
    game.dispose();
  }
});

Deno.test("a moving copy whose update missed server Ticks keeps moving (no hold state)", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        serverTimeMs: 1000,
        spawns: [testSpawn({
          netId: 4,
          transform: netTransformAt({ x: 0, y: 1, z: 0 }),
          velocity: { x: 7000, y: 0, z: 0 },
        })],
      }),
    );
    // The Owner's next update missed two server Ticks (a slow Frame on its side).
    client.deliver(
      "Snapshot",
      testSnapshot({
        serverTimeMs: 1150,
        updates: [testUpdate({ netId: 4, transform: netTransformAt({ x: 1.05, y: 1, z: 0 }) })],
      }),
    );
    client.serverNowMs = 1175; // render time 1075: halfway between the two states
    simulation.step(1);
    simulation.step(1);
    const copy = replicationOf(world)!.entities()[0].entity!;
    const position = (componentsOf(world, copy).transform as { position: Vec3 }).position;
    assertAlmostEquals(position.x, 0.525, 1e-3);
  } finally {
    game.dispose();
  }
});
