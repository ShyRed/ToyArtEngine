/**
 * Trigger and contact events (PHY-06, PHY-07; M02 contract §4.8): enters and exits with their
 * reasons, synthesized exits, sensor–sensor pairs, impacts above the threshold, deterministic
 * sorting, caps applied after sorting, exits never capped, TAE6302 rate limit.
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, getLogger, type Simulation, type SystemEvents } from "@toyart/core";
import { createEventBuffers, pushImpact, pushPair } from "../sync/event_buffers.ts";
import { EventDelivery } from "../systems/event_delivery.ts";
import {
  physicsTestBox,
  physicsTestEventLog,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "../testing/physics_test_plugin.ts";

/** Step `ticks` Ticks, collecting the given logs after each. */
function run(simulation: Simulation, ticks: number, logs: { collect(tick: number): void }[]): void {
  for (let i = 0; i < ticks; i++) {
    const tick = simulation.time.tick;
    simulation.step(1);
    for (const log of logs) log.collect(tick);
  }
}

function sensorAt(simulation: Simulation, y: number, layer = "trigger") {
  return simulation.world.spawn({
    transform: { position: { x: 0, y, z: 0 } },
    collider: { shape: { kind: "box", size: { x: 2, y: 2, z: 2 } }, sensor: true, layer },
  });
}

Deno.test("a dynamic body falling through a static sensor enters, then leaves", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const sensor = sensorAt(simulation, 0);
  const box = physicsTestBox(world, { x: 0, y: 3, z: 0 });
  const entered = physicsTestEventLog(world, "triggerEntered");
  const exited = physicsTestEventLog(world, "triggerExited");
  run(simulation, 90, [entered, exited]);
  assertEquals(entered.events.map((e) => e.event), [{ trigger: sensor.id, other: box.id }]);
  assertEquals(exited.events.map((e) => e.event), [
    { trigger: sensor.id, other: box.id, reason: "left" },
  ]);
  assert(exited.events[0].tick > entered.events[0].tick);
  simulation.dispose();
});

Deno.test("a character moved into a static sensor enters it", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const sensor = sensorAt(simulation, 10);
  const character = world.spawn({
    transform: { position: { x: 5, y: 10, z: 0 } },
    characterController: {},
  });
  world.resource("physics").settle();
  const entered = physicsTestEventLog(world, "triggerEntered");
  run(simulation, 1, [entered]);
  assertEquals(entered.events.length, 0);
  character.transform.position.x = 0; // external write: the capsule teleports into the sensor
  run(simulation, 3, [entered]);
  assertEquals(entered.events.map((e) => e.event), [{ trigger: sensor.id, other: character.id }]);
  simulation.dispose();
});

Deno.test("despawn, collider removal, sensor off and rebuilds synthesize exactly one exit", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const sensor = sensorAt(simulation, 0);
  const others = [0, 1, 2, 3].map((i) =>
    physicsTestBox(world, { x: -0.6 + i * 0.4, y: 0, z: 0 }, {
      rigidBody: { kind: "kinematicPosition" },
      collider: { shape: { kind: "box", size: { x: 0.2, y: 0.2, z: 0.2 } }, layer: "prop" },
    })
  );
  world.resource("physics").settle();
  const entered = physicsTestEventLog(world, "triggerEntered");
  const exited = physicsTestEventLog(world, "triggerExited");
  run(simulation, 1, [entered, exited]);
  assertEquals(entered.events.length, 4);
  world.despawn(others[0]);
  world.remove(others[1], "collider");
  others[2].collider.layer = "npc"; // layer change: rebuild
  sensor.collider.friction = 0.9; // in place: no exit
  run(simulation, 3, [entered, exited]);
  const reasons = exited.events.map((e) => [e.event.other, e.event.reason]);
  assertEquals(reasons, [
    [others[0].id, "despawned"],
    [others[1].id, "disabled"],
    [others[2].id, "disabled"],
  ]);
  // The rebuilt collider still overlaps and enters again.
  assertEquals(entered.events.slice(4).map((e) => e.event.other), [others[2].id]);
  sensor.collider.sensor = false; // the sensor itself stops being one
  run(simulation, 2, [entered, exited]);
  const after = exited.events.slice(3).map((e) => e.event.reason);
  assertEquals(after, ["disabled", "disabled"], "both remaining pairs end once");
  simulation.dispose();
});

Deno.test("a sensor on a dynamic body passing a static sensor on a custom layer emits nothing", async () => {
  const simulation = await physicsTestRapierSimulation({ physics: { layers: ["zone"] } });
  const world = simulation.world;
  sensorAt(simulation, 0, "zone");
  physicsTestBox(world, { x: 0, y: 3, z: 0 }, {
    collider: { shape: { kind: "box" }, sensor: true, layer: "zone" },
  });
  const entered = physicsTestEventLog(world, "triggerEntered");
  const exited = physicsTestEventLog(world, "triggerExited");
  run(simulation, 90, [entered, exited]);
  assertEquals(entered.events.length + exited.events.length, 0);
  simulation.dispose();
});

Deno.test("contact events: started and ended once, a < b; impacts only above the threshold", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const floor = physicsTestFloor(world);
  const box = physicsTestBox(world, { x: 0, y: 3, z: 0 }, {
    collider: { shape: { kind: "box" }, layer: "prop", contactEvents: true, impactThreshold: 50 },
  });
  const started = physicsTestEventLog(world, "contactStarted");
  const ended = physicsTestEventLog(world, "contactEnded");
  const impacts = physicsTestEventLog(world, "contactImpact");
  run(simulation, 120, [started, ended, impacts]);
  const a = floor.id < box.id ? floor.id : box.id;
  const b = floor.id < box.id ? box.id : floor.id;
  assertEquals(started.events.map((e) => e.event), [{ a, b }]);
  assert(impacts.events.length >= 1, "the landing exceeds 50 N");
  const landing = impacts.events[0];
  assert(landing.event.force > 50);
  assertEquals(landing.tick, started.events[0].tick);
  assert(impacts.events.every((e) => e.tick < landing.tick + 10), "resting (9.81 N) emits nothing");
  const fromAToB = box.id === b ? 1 : -1;
  assert(landing.event.direction.y * fromAToB > 0.9, "direction points from a toward b");
  box.transform.position.y = 10; // lift it away
  run(simulation, 2, [started, ended, impacts]);
  assertEquals(ended.events.map((e) => e.event), [{ a, b, reason: "left" }]);
  simulation.dispose();
});

/** A SystemEvents double that records emits. */
function recorder(): SystemEvents<never> & { readonly emitted: [string, unknown][] } {
  const emitted: [string, unknown][] = [];
  return {
    emitted,
    read: () => [],
    emit: (name: string, payload: unknown) => {
      emitted.push([name, payload]);
    },
  } as unknown as SystemEvents<never> & { readonly emitted: [string, unknown][] };
}

const LOG = getLogger("physics");

Deno.test("sorting: a shuffled drain gives the same emitted sequence", () => {
  const pairs: [number, number][] = [[5, 9], [2, 7], [2, 3], [9, 1], [4, 4], [2, 5]];
  const emit = (order: [number, number][]) => {
    const buffers = createEventBuffers();
    for (const [x, y] of order) {
      pushPair(buffers.triggerEntered, x, y);
      pushPair(buffers.contactStarted, Math.min(x, y), Math.max(x, y) + 10);
      pushImpact(buffers.contactImpact, x, y + 10, x * 3 + y, 0, 1, 0);
      pushImpact(buffers.contactImpact, x, y + 10, x * 3 + y + 100, 0, 1, 0);
    }
    const events = recorder();
    new EventDelivery().deliver(buffers, events, 64, 0, 60, LOG);
    return events.emitted;
  };
  const sorted = emit(pairs);
  const shuffled = emit([...pairs].reverse().sort((p, q) => (p[1] * 7) % 5 - (q[1] * 7) % 5));
  assertEquals(shuffled, sorted);
  const triggers = sorted.filter(([name]) => name === "triggerEntered").map(([, p]) => p);
  assertEquals(triggers[0], { trigger: 2, other: 3 });
  const impacts = sorted.filter(([name]) => name === "contactImpact").map(([, p]) =>
    (p as { force: number }).force
  );
  assert(impacts[0] > impacts[1], "equal pairs: descending force");
});

Deno.test("caps apply after sorting; exits are never capped; exits of dropped enters are dropped", () => {
  const logs = captureLogs();
  try {
    const delivery = new EventDelivery();
    const buffers = createEventBuffers();
    for (let i = 99; i >= 0; i--) pushPair(buffers.triggerEntered, 1, 100 + i);
    let events = recorder();
    delivery.deliver(buffers, events, 64, 0, 60, LOG);
    const others = events.emitted.map(([, p]) => (p as { other: number }).other);
    assertEquals(others, Array.from({ length: 64 }, (_, i) => 100 + i), "the 64 smallest keys");
    assertEquals(delivery.dropped, 36);
    for (let i = 0; i < 100; i++) pushPair(buffers.triggerExited, 1, 100 + i, 0);
    events = recorder();
    delivery.deliver(buffers, events, 64, 1, 60, LOG);
    assertEquals(events.emitted.length, 64, "only exits whose enter was emitted");
    assertEquals(delivery.activePairs, 0);
    // TAE6302 at most once per second of Ticks.
    for (let tick = 2; tick < 200; tick++) {
      for (let i = 0; i < 70; i++) pushPair(buffers.contactStarted, i, 1000 + tick);
      delivery.deliver(buffers, recorder(), 64, tick, 60, LOG);
    }
    const warnings = logs.records.filter((r) => r.code === "TAE6302").length;
    assertEquals(warnings, 4, "Ticks 0, 60, 120, 180");
  } finally {
    logs.dispose();
  }
});

Deno.test("an Entity despawned inside a sensor gets one exit, never a second from Rapier", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  sensorAt(simulation, 0);
  const box = physicsTestBox(world, { x: 0, y: 0, z: 0 }, {
    rigidBody: { kind: "kinematicPosition" },
  });
  world.resource("physics").settle();
  const exited = physicsTestEventLog(world, "triggerExited");
  run(simulation, 1, [exited]);
  world.despawn(box);
  run(simulation, 5, [exited]);
  assertEquals(exited.events.map((e) => e.event.reason), ["despawned"]);
  simulation.dispose();
});
