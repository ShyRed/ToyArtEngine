/**
 * Axis Locks for bodies (PHY-08; M02 contract §4.3, invariant P5): the lane exit criterion, topDown
 * rotation locks, custom locks, velocity writes zeroing locked components, Perspective changes and
 * teleport moving the lane. Characters: `controllers/character_lane_test.ts` (stream P2).
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { quat, SeededRandom, type Simulation } from "@toyart/core";
import type { RapierBackend } from "./backend/rapier_backend.ts";
import type { PhysicsWorldState } from "./physics_world_state.ts";
import { teleport } from "./teleport.ts";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "./testing/physics_test_plugin.ts";

function backendOf(simulation: Simulation): RapierBackend {
  return (simulation.world.resource("physics") as PhysicsWorldState).backend as RapierBackend;
}

Deno.test("600 Ticks of a Z-locked box hit by 50 free boxes and a tilted deflector, lane 0.3: transform.z === 0.3 exactly and abs(rapierZ − 0.3) ≤ 1e-6", async () => {
  const simulation = await physicsTestRapierSimulation({ perspective: "sideScroller" });
  const world = simulation.world;
  physicsTestFloor(world);
  const locked = physicsTestBox(world, { x: 0, y: 0.5, z: 0.3 });
  const deflector = quat.fromEulerDeg({ x: 0, y: 0, z: 0, w: 1 }, 30, 0, 15);
  world.spawn({
    transform: { position: { x: 0, y: 3, z: 0 }, rotation: deflector },
    collider: { shape: { kind: "box", size: { x: 3, y: 0.2, z: 3 } } },
  });
  const random = new SeededRandom(7);
  for (let i = 0; i < 50; i++) {
    physicsTestBox(world, {
      x: random.range(-1.5, 1.5),
      y: 4 + i * 0.6,
      z: random.range(-0.6, 1.2),
    }, {
      rigidBody: { kind: "dynamic", axisLocks: "none" },
      collider: { shape: { kind: "box", size: { x: 0.4, y: 0.4, z: 0.4 } }, layer: "prop" },
    });
  }
  world.resource("physics").settle();
  const body = backendOf(simulation).slotOf(locked.id)!.body!;
  let maxRapierError = 0;
  for (let tick = 0; tick < 600; tick++) {
    simulation.step(1);
    assertEquals(locked.transform.position.z, 0.3, `tick ${tick}`);
    maxRapierError = Math.max(maxRapierError, Math.abs(body.translation().z - 0.3));
  }
  assert(maxRapierError <= 1e-6, `Rapier z error ${maxRapierError}`);
  simulation.dispose();
});

Deno.test("topDown locks X/Z rotation: a struck box only turns about Y", async () => {
  const simulation = await physicsTestRapierSimulation({ perspective: "topDown" });
  const world = simulation.world;
  physicsTestFloor(world);
  const box = physicsTestBox(world, { x: 0, y: 0.5, z: 0 }, {
    rigidBody: { kind: "dynamic", angularVelocity: { x: 300, y: 90, z: -200 } },
  });
  simulation.step(30);
  const q = box.transform.rotation;
  assertAlmostEquals(q.x, 0, 1e-5);
  assertAlmostEquals(q.z, 0, 1e-5);
  assert(Math.abs(q.y) > 0.01, "turned about Y");
  assertEquals(box.rigidBody.angularVelocity.x, 0);
  assertEquals(box.rigidBody.angularVelocity.z, 0);
  simulation.dispose();
});

Deno.test("custom locks and velocity writes: locked components are zeroed, the axis is kept", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const box = physicsTestBox(world, { x: 1.25, y: 5, z: 0 }, {
    rigidBody: {
      kind: "dynamic",
      axisLocks: "custom",
      lockTranslation: { x: true, y: false, z: false },
    },
  });
  box.rigidBody.velocity.x = 7; // a gameplay write into a locked axis
  box.rigidBody.velocity.z = 2;
  simulation.step(10);
  assertEquals(box.transform.position.x, 1.25);
  assertEquals(box.rigidBody.velocity.x, 0);
  assertAlmostEquals(box.rigidBody.velocity.z, 2, 1e-4);
  simulation.dispose();
});

Deno.test("a Perspective change re-locks bodies; the lane is the z when the lock takes effect", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const box = physicsTestBox(world, { x: 0, y: 5, z: 0 }, {
    rigidBody: { kind: "dynamic", gravityScale: 0, velocity: { x: 0, y: 0, z: 1 } },
  });
  simulation.step(30);
  assert(box.transform.position.z > 0.4);
  world.resource("perspective").set("sideScroller");
  simulation.step(1);
  const lane = box.transform.position.z;
  simulation.step(30);
  assertEquals(box.transform.position.z, lane);
  assertEquals(box.rigidBody.velocity.z, 0);
  const body = backendOf(simulation).slotOf(box.id)!.body!;
  assertAlmostEquals(body.translation().z, lane, 1e-6, "the Rapier body stays in the lane");
  assertEquals(body.linvel().z, 0, "the velocity on the newly locked axis is gone");
  simulation.dispose();
});

Deno.test("teleport moves the lane of a Z-locked body", async () => {
  const simulation = await physicsTestRapierSimulation({ perspective: "sideScroller" });
  const world = simulation.world;
  physicsTestFloor(world);
  const box = physicsTestBox(world, { x: 0, y: 0.5, z: 0 });
  world.resource("physics").settle();
  simulation.step(5);
  teleport(world, box.id, { x: 2, y: 3, z: 1.2 });
  simulation.step(120);
  assertEquals(box.transform.position.z, 1.2);
  assertAlmostEquals(box.transform.position.x, 2, 1e-3);
  assertAlmostEquals(box.transform.position.y, 0.5, 0.02);
  simulation.dispose();
});
