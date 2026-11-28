/**
 * Physics stats (M02 contract §4.5): counters follow the World; `stepMs` is measured by the Rapier
 * backend (0 with the fake) and, being a Resource value, never changes `hashWorld`.
 */

import { assert, assertEquals } from "@std/assert";
import { hashWorld } from "@toyart/core";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
  physicsTestSimulation,
} from "./testing/physics_test_plugin.ts";

Deno.test("stats count bodies, colliders, characters, joints, awake bodies and steps", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  for (let i = 0; i < 20; i++) physicsTestBox(world, { x: i * 1.5, y: 0.5, z: 0 });
  physicsTestBox(world, { x: 0, y: 3, z: 3 }, { joint: { kind: "spherical" } });
  world.spawn({ transform: { position: { x: -5, y: 1, z: 0 } }, characterController: {} });
  const physics = world.resource("physics");
  physics.settle();
  simulation.step(29);
  const stats = physics.stats;
  assertEquals(stats.bodies, 21);
  assertEquals(stats.colliders, 23, "floor, 21 boxes and the capsule");
  assertEquals(stats.characters, 1);
  assertEquals(stats.joints, 1);
  assertEquals(stats.steps, 30, "29 Ticks + the settle step");
  assert(stats.awakeBodies >= 1 && stats.awakeBodies <= 21);
  let measured = 0;
  for (let i = 0; i < 30; i++) {
    simulation.step(1);
    assert(physics.stats.stepMs >= 0);
    measured = Math.max(measured, physics.stats.stepMs);
  }
  assert(measured > 0, "the Rapier backend measures world.step");
  simulation.dispose();
});

Deno.test("the fake backend reports stepMs 0; stepMs never changes hashWorld", async () => {
  const simulation = await physicsTestSimulation({ load: true });
  const world = simulation.world;
  physicsTestBox(world, { x: 0, y: 2, z: 0 });
  simulation.step(10);
  const physics = world.resource("physics");
  assertEquals(physics.stats.stepMs, 0);
  const before = hashWorld(world);
  (physics.stats as { stepMs: number }).stepMs = 123.456;
  assertEquals(hashWorld(world), before);
  simulation.dispose();
});
