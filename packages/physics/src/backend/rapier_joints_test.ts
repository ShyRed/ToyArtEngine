/**
 * Joints (PHY-15; M02 contract §6.3): revolute limits and motors, prismatic limits and position
 * motor, spherical length, fixed pairs, a despawned `other`, and TAE6401.
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, type Quat, type Simulation, vec3 } from "@toyart/core";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "../testing/physics_test_plugin.ts";
import type { RapierBackend } from "./rapier_backend.ts";

function backendOf(simulation: Simulation): RapierBackend {
  return (simulation.world.resource("physics") as PhysicsWorldState).backend as RapierBackend;
}

/** Rotation angle about Z in degrees. */
function angleZ(q: Readonly<Quat>): number {
  return (2 * Math.atan2(q.z, q.w) * 180) / Math.PI;
}

const O = { x: 0, y: 0, z: 0 };

Deno.test("revolute limits ±45°: a hanging bar comes to rest at -45°", async () => {
  const simulation = await physicsTestRapierSimulation();
  const bar = physicsTestBox(simulation.world, { x: 1, y: 5, z: 0 }, {
    collider: { shape: { kind: "box", size: { x: 2, y: 0.2, z: 0.2 } }, layer: "prop" },
    rigidBody: { kind: "dynamic", angularDamping: 1 },
    joint: {
      kind: "revolute",
      other: null,
      anchor: { x: -1, y: 0, z: 0 },
      otherAnchor: { x: 0, y: 5, z: 0 },
      axis: { x: 0, y: 0, z: 1 },
      limits: { enabled: true, min: -45, max: 45 },
    },
  });
  simulation.step(300);
  assertAlmostEquals(angleZ(bar.transform.rotation), -45, 1.5);
  assertEquals(backendOf(simulation).stats.joints, 1);
  simulation.dispose();
});

Deno.test("a revolute velocity motor spins at its target speed", async () => {
  const simulation = await physicsTestRapierSimulation();
  const wheel = physicsTestBox(simulation.world, { x: 0, y: 5, z: 0 }, {
    rigidBody: { kind: "dynamic", gravityScale: 0, angularDamping: 0 },
    joint: {
      kind: "revolute",
      other: null,
      otherAnchor: { x: 0, y: 5, z: 0 },
      axis: { x: 0, y: 1, z: 0 },
      motor: { mode: "velocity", velocity: 90, damping: 50, maxForce: 1000 },
    },
  });
  simulation.step(120);
  assertAlmostEquals(wheel.rigidBody.angularVelocity.y, 90, 2);
  simulation.dispose();
});

Deno.test("prismatic limits hold and a position motor reaches its target", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const drawer = physicsTestBox(world, { x: 0, y: 5, z: 0 }, {
    rigidBody: { kind: "dynamic", gravityScale: 0 },
    joint: {
      kind: "prismatic",
      other: null,
      otherAnchor: { x: 0, y: 5, z: 0 },
      axis: { x: 1, y: 0, z: 0 },
      limits: { enabled: true, min: -0.5, max: 2 },
      motor: { mode: "position", target: 1.5, stiffness: 200, damping: 40, maxForce: 1000 },
    },
  });
  simulation.step(240);
  assertAlmostEquals(drawer.transform.position.x, 1.5, 0.05);
  assertAlmostEquals(drawer.transform.position.y, 5, 0.01);
  drawer.joint!.motor.target = 5; // beyond the limit: in place, clamped by the limit
  simulation.step(240);
  assertAlmostEquals(drawer.transform.position.x, 2, 0.05);
  simulation.dispose();
});

Deno.test("a spherical joint keeps its length; a fixed joint keeps the pair rigid", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const pendulum = physicsTestBox(world, { x: 1, y: 6, z: 0 }, {
    collider: { shape: { kind: "sphere", radius: 0.2 }, layer: "prop" },
    joint: {
      kind: "spherical",
      other: null,
      anchor: { x: -1, y: 1, z: 1 },
      otherAnchor: { x: 0, y: 7, z: 1 },
    },
  });
  const a = physicsTestBox(world, { x: 5, y: 3, z: 0 });
  const b = physicsTestBox(world, { x: 6.5, y: 3, z: 0 }, {
    joint: {
      kind: "fixed",
      other: a.id,
      anchor: { x: -0.75, y: 0, z: 0 },
      otherAnchor: { x: 0.75, y: 0, z: 0 },
    },
  });
  const pivot = { x: 0, y: 7, z: 1 };
  const length = vec3.distance(pendulum.transform.position, pivot); // anchor points coincide
  for (let tick = 0; tick < 180; tick++) {
    simulation.step(1);
    assertAlmostEquals(vec3.distance(pendulum.transform.position, pivot), length, 0.02);
    assertAlmostEquals(vec3.distance(a.transform.position, b.transform.position), 1.5, 0.02);
  }
  assert(a.transform.position.y < 1, "the fixed pair fell together");
  simulation.dispose();
});

Deno.test("despawning `other` drops the joint; pointing to a live body recreates it", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const anchor = physicsTestBox(world, { x: 0, y: 5, z: 0 }, { rigidBody: { kind: "fixed" } });
  const hanging = physicsTestBox(world, { x: 0, y: 3, z: 0 }, {
    joint: {
      kind: "spherical",
      other: anchor.id,
      anchor: { x: 0, y: 1, z: 0 },
      otherAnchor: { x: 0, y: -1, z: 0 },
    },
  });
  const backend = backendOf(simulation);
  simulation.step(30);
  assertEquals(backend.stats.joints, 1);
  world.despawn(anchor);
  simulation.step(30);
  assertEquals(backend.stats.joints, 0);
  assert(hanging.transform.position.y < 3, "free to fall");
  const second = physicsTestBox(world, { x: 3, y: 8, z: 0 }, { rigidBody: { kind: "fixed" } });
  hanging.joint!.other = second.id;
  simulation.step(1);
  assertEquals(backend.stats.joints, 1);
  simulation.dispose();
});

Deno.test("invalid joints log TAE6401 once per change and build nothing", async () => {
  const logs = captureLogs();
  try {
    const simulation = await physicsTestRapierSimulation();
    const world = simulation.world;
    const plain = world.spawn({ transform: {} });
    const self = physicsTestBox(world, { x: 0, y: 0, z: 0 });
    world.add(self, "joint", { kind: "fixed", other: self.id });
    physicsTestBox(world, { x: 2, y: 0, z: 0 }, { joint: { kind: "revolute", axis: O } });
    physicsTestBox(world, { x: 4, y: 0, z: 0 }, {
      joint: { kind: "prismatic", limits: { enabled: true, min: 2, max: 1 } },
    });
    physicsTestBox(world, { x: 6, y: 0, z: 0 }, { joint: { kind: "fixed", other: plain.id } });
    simulation.step(5);
    const reasons = logs.records.filter((r) => r.code === "TAE6401").map((r) => r.message);
    assertEquals(reasons.length, 4);
    assertEquals(backendOf(simulation).stats.joints, 0);
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});
