/**
 * Enters that were not delivered yet (M02 contract §4.8 implementation note): an enter from
 * `settle()` and an exit that ends it before the next `physics.step` (a despawn or rebuild outside
 * phases, a move out in Tick 0) cancel each other, so no pair is left "inside" for good and no dead
 * Entity gets an enter. Also: turning `contactEvents` off while touching ends the contact, and an
 * EntityId beyond the pair key range logs TAE6006 once.
 */

import { assertEquals } from "@std/assert";
import { captureLogs, type Entity, type Simulation } from "@toyart/core";
import { PAIR_KEY_FACTOR } from "./rapier_events.ts";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import { teleport } from "../teleport.ts";
import {
  physicsTestBox,
  physicsTestEventLog,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "../testing/physics_test_plugin.ts";

/** A static sensor and a kinematic box inside it, settled like a Level load. */
async function settledOverlap() {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const sensor = world.spawn({
    transform: { position: { x: 0, y: 0, z: 0 } },
    collider: { shape: { kind: "box", size: { x: 2, y: 2, z: 2 } }, sensor: true },
  });
  const box = physicsTestBox(world, { x: 0, y: 0, z: 0 }, {
    rigidBody: { kind: "kinematicPosition" },
    collider: { shape: { kind: "box", size: { x: 0.2, y: 0.2, z: 0.2 } }, layer: "prop" },
  });
  world.resource("physics").settle();
  const entered = physicsTestEventLog(world, "triggerEntered");
  const exited = physicsTestEventLog(world, "triggerExited");
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      const tick = simulation.time.tick;
      simulation.step(1);
      entered.collect(tick);
      exited.collect(tick);
    }
  };
  return { simulation, world, sensor, box, entered, exited, run };
}

function activePairs(simulation: Simulation): number {
  return (simulation.world.resource("physics") as PhysicsWorldState).delivery.activePairs;
}

Deno.test("settle, then despawn outside phases: no enter for the dead Entity and no stale pair", async () => {
  const scene = await settledOverlap();
  scene.world.despawn(scene.box);
  scene.run(3);
  assertEquals(scene.entered.events.length, 0);
  assertEquals(scene.exited.events.length, 0);
  assertEquals(activePairs(scene.simulation), 0);
  scene.simulation.dispose();
});

Deno.test("settle, then a move out in Tick 0: every emitted enter has its exit", async () => {
  const scene = await settledOverlap();
  teleport(scene.world, scene.box.id, { x: 20, y: 0, z: 0 });
  scene.run(5);
  assertEquals(scene.entered.events.length, scene.exited.events.length);
  assertEquals(activePairs(scene.simulation), 0, "the pair is not left inside");
  scene.simulation.dispose();
});

Deno.test("settle, then a rebuild outside phases: the pair enters once", async () => {
  const scene = await settledOverlap();
  scene.box.collider!.layer = "npc"; // structural: rebuild with a synthesized exit
  scene.run(3);
  assertEquals(scene.entered.events.map((e) => e.event), [
    { trigger: scene.sensor.id, other: scene.box.id },
  ]);
  assertEquals(scene.exited.events.length, 0);
  assertEquals(activePairs(scene.simulation), 1);
  scene.simulation.dispose();
});

Deno.test("turning contactEvents off while touching ends the contact once", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const floor = physicsTestFloor(world);
  const box = physicsTestBox(world, { x: 0, y: 0.5, z: 0 }, {
    collider: { shape: { kind: "box" }, contactEvents: true },
  });
  world.resource("physics").settle();
  const started = physicsTestEventLog(world, "contactStarted");
  const ended = physicsTestEventLog(world, "contactEnded");
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      const tick = simulation.time.tick;
      simulation.step(1);
      started.collect(tick);
      ended.collect(tick);
    }
  };
  run(10);
  assertEquals(started.events.map((e) => e.event), [{ a: floor.id, b: box.id }]);
  box.collider.contactEvents = false;
  run(2);
  teleport(world, box.id, { x: 0, y: 10, z: 0 });
  run(5);
  assertEquals(ended.events.map((e) => e.event), [{ a: floor.id, b: box.id, reason: "disabled" }]);
  assertEquals(activePairs(simulation), 0);
  simulation.dispose();
});

Deno.test("an Entity id at or above 2^26 getting a body logs TAE6006 once", async () => {
  const logs = captureLogs();
  try {
    const simulation = await physicsTestRapierSimulation();
    const backend = (simulation.world.resource("physics") as PhysicsWorldState).backend!;
    const real = physicsTestFloor(simulation.world) as Entity;
    for (const offset of [0, 1]) {
      // Ids come from a counter; a copy with a large id stands in for a very long session.
      backend.syncEntity({ ...real, id: PAIR_KEY_FACTOR + offset } as Entity);
    }
    assertEquals(logs.records.filter((r) => r.code === "TAE6006").length, 1);
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});
