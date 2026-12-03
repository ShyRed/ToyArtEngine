/**
 * M13 physics streaming (§6.2, §8.2, §8.4): Recenters far from the World origin keep velocities,
 * sleeping state and contacts; `freezeBody` holds a body still; `physicsStats` reports the time
 * spent on streamed colliders.
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  defineComponent,
  definePlugin,
  field,
  type FloatingOrigin,
  type SpawnData,
  type Vec3,
  type World,
} from "@toyart/core";
import type { RapierBackend } from "./backend/rapier_backend.ts";
import type { PhysicsWorldState } from "./physics_world_state.ts";
import { freezeBody, physicsStats } from "./streaming.ts";
import {
  physicsTestBox,
  physicsTestEventLog,
  physicsTestRapierSimulation,
  physicsTestSimulation,
} from "./testing/physics_test_plugin.ts";

/** Move the origin like `engine.recenter` would. */
function setOrigin(origin: FloatingOrigin, to: Vec3): void {
  const mutable = origin as { position: Vec3; version: number };
  mutable.position = { x: to.x, y: to.y, z: to.z };
  mutable.version++;
}

/** A 40 m static floor whose top is at y = 0, centred on (x, z). */
function floorAt(world: World, x: number, z: number): void {
  world.spawn({
    transform: { position: { x, y: -0.5, z } },
    collider: { shape: { kind: "box", size: { x: 40, y: 1, z: 40 } } },
  });
}

for (const distance of [20_000, 1_000_000]) {
  Deno.test(`a Recenter at ${distance / 1000} km keeps velocities, sleep and contacts`, async () => {
    const tile = 1024;
    const before = Math.round(distance / tile) * tile;
    const simulation = await physicsTestRapierSimulation();
    const world = simulation.world;
    // The previous tile: the bodies sit 1000 m from it in physics space, as before a real Recenter.
    setOrigin(world.resource("floatingOrigin"), { x: before - tile, y: 0, z: 0 });
    simulation.step(1);
    const cx = before - 24; // World x of the scene, 1000 m from the old origin
    floorAt(world, cx, 0);
    const resting = physicsTestBox(world, { x: cx + 2, y: 0.5, z: 0 }, {
      collider: { shape: { kind: "box" }, layer: "prop", contactEvents: true },
    });
    const sliding = physicsTestBox(world, { x: cx - 3, y: 0.5, z: -6 }, {
      rigidBody: { kind: "dynamic", velocity: { x: 0, y: 0, z: 2 }, canSleep: false },
      collider: { shape: { kind: "box" }, layer: "prop", friction: 0 },
    });
    const physics = world.resource("physics") as PhysicsWorldState;
    physics.settle();
    simulation.step(120);
    const backend = physics.backend as RapierBackend;
    const restingBody = backend.slotOf(resting.id)!.body!;
    assert(restingBody.isSleeping(), "the resting box fell asleep before the Recenter");
    const started = physicsTestEventLog(world, "contactStarted");
    const ended = physicsTestEventLog(world, "contactEnded");
    const restingAt = { ...resting.transform.position };
    const slidingVelocity = sliding.rigidBody.velocity.z;
    const slidingZ = sliding.transform.position.z;
    setOrigin(world.resource("floatingOrigin"), { x: before, y: 0, z: 0 });
    for (let i = 0; i < 30; i++) {
      simulation.step(1);
      started.collect(simulation.time.tick);
      ended.collect(simulation.time.tick);
    }
    assertEquals(ended.events.length, 0, "no contact ended across the Recenter");
    assertEquals(started.events.length, 0, "no contact restarted across the Recenter");
    assert(restingBody.isSleeping(), "the resting box still sleeps");
    assertAlmostEquals(restingBody.translation().x, restingAt.x - before, 1e-3);
    assertEquals(resting.transform.position.x, restingAt.x, "World Positions never change");
    assertAlmostEquals(resting.transform.position.y, restingAt.y, 1e-3);
    assertAlmostEquals(sliding.rigidBody.velocity.z, slidingVelocity, 0.05);
    assertAlmostEquals(sliding.transform.position.z, slidingZ + slidingVelocity * 0.5, 0.05);
    assertAlmostEquals(
      sliding.transform.position.y,
      0.5,
      0.01,
      "the sliding box stays on the floor",
    );
    simulation.dispose();
  });
}

Deno.test("freezeBody holds a falling Rapier body and releases it", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const box = physicsTestBox(world, { x: 0, y: 10, z: 0 });
  simulation.step(10);
  const y = box.transform.position.y;
  assert(y < 10, "the box was falling");
  assert(freezeBody(world, box.id, true));
  simulation.step(60);
  assertAlmostEquals(box.transform.position.y, y, 1e-3, "frozen: no fall");
  assert(freezeBody(world, box.id, false));
  simulation.step(10);
  assert(box.transform.position.y < y - 0.1, "unfrozen: falls again");
  simulation.dispose();
});

Deno.test("freezeBody on the fake backend and without a dynamic body", async () => {
  const simulation = await physicsTestSimulation({ load: true });
  const world = simulation.world;
  const box = physicsTestBox(world, { x: 0, y: 10, z: 0 });
  const wall = world.spawn({
    transform: { position: { x: 5, y: 0, z: 0 } },
    collider: { shape: { kind: "box" } },
  });
  simulation.step(1);
  assert(freezeBody(world, box.id, true));
  const y = box.transform.position.y;
  simulation.step(20);
  assertEquals(box.transform.position.y, y);
  assertEquals(freezeBody(world, wall.id, true), false, "a static collider has no body to freeze");
  simulation.dispose();
});

/** A stand-in for the engine's `streamedChunk` Component (physics reads it by name only). */
const streamedMarker = definePlugin({
  name: "streamedMarker",
  components: [
    defineComponent("streamedChunk", {
      doc: "Test stand-in for the engine's streamedChunk.",
      fields: { x: field.integer(), z: field.integer(), detail: field.string() },
    }),
  ],
});

Deno.test("physicsStats reports the streamed collider time of the last Tick only", async () => {
  const simulation = await physicsTestRapierSimulation({ plugins: [streamedMarker] });
  const world = simulation.world;
  simulation.step(1);
  assertEquals(physicsStats(world).streamedColliderMs, 0);
  // Several large heightfields, so the time is measurable at any timer resolution.
  const heights = new Array(257 * 257).fill(0);
  for (let i = 0; i < 8; i++) {
    world.spawn({
      streamedChunk: { x: i, z: 0, detail: "simulate" },
      transform: { position: { x: i * 64, y: 0, z: 0 } },
      collider: {
        shape: {
          kind: "heightfield",
          rows: 257,
          columns: 257,
          size: { x: 64, y: 1, z: 64 },
          heights,
        },
      },
    } as unknown as SpawnData);
  }
  simulation.step(1);
  const built = physicsStats(world).streamedColliderMs;
  assert(built > 0, `building a streamed heightfield is timed (${built} ms)`);
  simulation.step(1);
  assertEquals(physicsStats(world).streamedColliderMs, 0, "nothing built in this Tick");
  assertEquals(physicsStats(world), world.resource("physics").stats);
  simulation.dispose();
});
