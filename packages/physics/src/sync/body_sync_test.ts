/**
 * Bodies from Component data (PHY-02, PHY-04; M02 contract §4.3, §4.6, §4.7, invariant P1): each
 * kind, mass, damping, gravity scale, CCD, sleep, external writes, driven bodies reaching their
 * targets, the refusals TAE6103/TAE6104/TAE6105, ignored layer pairs, and rebuilds from data.
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, type Simulation } from "@toyart/core";
import type { RapierBackend } from "../backend/rapier_backend.ts";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import { applyImpulse } from "../impulses.ts";
import { RigidBody } from "../components/rigid_body.ts";
import { Collider } from "../components/collider.ts";
import { Joint } from "../components/joint.ts";
import { CharacterController } from "../components/character_controller.ts";
import { CharacterState } from "../components/character_state.ts";
import { CharacterIntent } from "../components/character_intent.ts";
import { PlatformPath } from "../components/platform_path.ts";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "../testing/physics_test_plugin.ts";

function backendOf(simulation: Simulation): RapierBackend {
  return (simulation.world.resource("physics") as PhysicsWorldState).backend as RapierBackend;
}

Deno.test("dynamic bodies fall and rest; fixed bodies never move", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const dynamic = physicsTestBox(world, { x: 0, y: 3, z: 0 });
  const fixed = physicsTestBox(world, { x: 3, y: 3, z: 0 }, {
    rigidBody: { kind: "fixed" },
  });
  world.resource("physics").settle();
  simulation.step(120);
  assertAlmostEquals(dynamic.transform.position.y, 0.5, 0.01);
  assertEquals(fixed.transform.position.y, 3);
  simulation.dispose();
});

Deno.test("mass sets the total; mass 0 uses collider density", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const heavy = physicsTestBox(world, { x: 0, y: 3, z: 0 }, {
    rigidBody: { kind: "dynamic", mass: 7 },
  });
  const dense = physicsTestBox(world, { x: 3, y: 3, z: 0 }, {
    collider: { shape: { kind: "box", size: { x: 1, y: 2, z: 1 } }, density: 3, layer: "prop" },
  });
  const backend = backendOf(simulation);
  assertAlmostEquals(backend.slotOf(heavy.id)!.body!.mass(), 7, 1e-4);
  assertAlmostEquals(backend.slotOf(dense.id)!.body!.mass(), 6, 1e-4);
  heavy.rigidBody.mass = 2; // applied in place at the next sync
  simulation.step(1);
  assertAlmostEquals(backend.slotOf(heavy.id)!.body!.mass(), 2, 1e-4);
  simulation.dispose();
});

Deno.test("linear damping decays velocity exponentially; gravity scale multiplies gravity", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const damped = physicsTestBox(world, { x: 0, y: 0, z: 20 }, {
    rigidBody: {
      kind: "dynamic",
      gravityScale: 0,
      linearDamping: 1,
      velocity: { x: 10, y: 0, z: 0 },
    },
  });
  const floating = physicsTestBox(world, { x: 5, y: 0, z: 0 }, {
    rigidBody: { kind: "dynamic", gravityScale: 0 },
  });
  const double = physicsTestBox(world, { x: 10, y: 0, z: 0 }, {
    rigidBody: { kind: "dynamic", gravityScale: 2 },
  });
  const single = physicsTestBox(world, { x: 15, y: 0, z: 0 });
  simulation.step(60);
  assertAlmostEquals(damped.rigidBody.velocity.x, 10 * Math.exp(-1), 0.1);
  assertEquals(floating.transform.position.y, 0);
  assertAlmostEquals(double.transform.position.y / single.transform.position.y, 2, 0.02);
  simulation.dispose();
});

Deno.test("ccd, canSleep and startAsleep reach Rapier", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const fast = physicsTestBox(world, { x: 0, y: 3, z: 0 }, {
    rigidBody: { kind: "dynamic", ccd: true },
  });
  const restless = physicsTestBox(world, { x: 3, y: 0.5, z: 0 }, {
    rigidBody: { kind: "dynamic", canSleep: false },
  });
  const sleeper = physicsTestBox(world, { x: 6, y: 0.5, z: 0 }, {
    rigidBody: { kind: "dynamic", startAsleep: true },
  });
  const settler = physicsTestBox(world, { x: 9, y: 0.5, z: 0 });
  const backend = backendOf(simulation);
  assertEquals(backend.slotOf(fast.id)!.body!.isCcdEnabled(), true);
  assertEquals(backend.slotOf(sleeper.id)!.body!.isSleeping(), true);
  world.resource("physics").settle();
  simulation.step(240);
  assertEquals(backend.slotOf(restless.id)!.body!.isSleeping(), false);
  assertEquals(backend.slotOf(settler.id)!.body!.isSleeping(), true);
  simulation.dispose();
});

Deno.test("a touching stack created with startAsleep stays asleep until something pushes it", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const stack = [0, 1, 2, 3].map((level) =>
    physicsTestBox(world, { x: 0, y: 0.5 + level, z: 0 }, {
      rigidBody: { kind: "dynamic", startAsleep: true },
    })
  );
  const backend = backendOf(simulation);
  const asleep = () => stack.map((box) => backend.slotOf(box.id)!.body!.isSleeping());
  world.resource("physics").settle();
  simulation.step(60);
  assertEquals(asleep(), [true, true, true, true]);
  // Where Rapier keeps the top box is what its transform says (at most one step of gravity down).
  const top = stack[3];
  const rapierY = backend.slotOf(top.id)!.body!.translation().y;
  assertEquals(top.transform.position.y, rapierY);
  assert(top.transform.position.y <= 3.5 && top.transform.position.y > 3.49);
  assertEquals(top.rigidBody.velocity.y, 0);
  applyImpulse(world, top.id, { x: 5, y: 0, z: 0 });
  simulation.step(1);
  assertEquals(backend.slotOf(top.id)!.body!.isSleeping(), false);
  simulation.dispose();
});

Deno.test("external writes: transform teleports, velocity sets and wakes", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const box = physicsTestBox(world, { x: 0, y: 0.5, z: 0 });
  world.resource("physics").settle();
  simulation.step(240);
  const body = backendOf(simulation).slotOf(box.id)!.body!;
  assert(body.isSleeping());
  box.transform.position.x = 4;
  box.transform.position.y = 2;
  simulation.step(1);
  assertAlmostEquals(box.transform.position.x, 4, 1e-3);
  assert(box.transform.position.y < 2 && box.transform.position.y > 1.9, "teleported, then fell");
  box.rigidBody.velocity.x = 3;
  simulation.step(1);
  assert(!body.isSleeping());
  assert(box.transform.position.x > 4.04, "the written velocity moved it");
  simulation.dispose();
});

Deno.test("kinematicPosition follows transform exactly; kinematicVelocity moves by velocity", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const driven = physicsTestBox(world, { x: 0, y: 1, z: 0 }, {
    rigidBody: { kind: "kinematicPosition" },
  });
  const cruiser = physicsTestBox(world, { x: 0, y: 5, z: 0 }, {
    rigidBody: { kind: "kinematicVelocity", velocity: { x: 0, y: 0, z: 1.5 } },
  });
  const body = backendOf(simulation).slotOf(driven.id)!.body!;
  for (let tick = 0; tick < 120; tick++) {
    driven.transform.position.x = Math.sin(tick / 10) * 3;
    simulation.step(1);
    assertAlmostEquals(body.translation().x, driven.transform.position.x, 1e-4);
    assertAlmostEquals(driven.rigidBody.velocity.y, 0, 1e-3, "derived velocities written back");
  }
  assertAlmostEquals(cruiser.transform.position.z, 1.5 * 2, 1e-3);
  assertEquals(cruiser.transform.position.y, 5, "driven bodies ignore gravity");
  simulation.dispose();
});

Deno.test("a lift touching both shaft walls reaches every target within 1e-4 m each Tick", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  for (const x of [-1.5, 1.5]) {
    world.spawn({
      transform: { position: { x, y: 5, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 1, y: 10, z: 2 } } },
    });
  }
  // 2 m wide lift between walls whose faces are at x = ±1: touching both.
  const lift = physicsTestBox(world, { x: 0, y: 0.25, z: 0 }, {
    rigidBody: { kind: "kinematicPosition" },
    collider: { shape: { kind: "box", size: { x: 2, y: 0.5, z: 2 } }, layer: "world" },
  });
  const rider = physicsTestBox(world, { x: 0, y: 1, z: 0 });
  world.resource("physics").settle();
  const body = backendOf(simulation).slotOf(lift.id)!.body!;
  for (let tick = 0; tick < 240; tick++) {
    lift.transform.position.y = 0.25 + Math.min(tick, 160) * (1.5 / 60);
    simulation.step(1);
    assertAlmostEquals(body.translation().y, lift.transform.position.y, 1e-4, `tick ${tick}`);
    assertAlmostEquals(body.translation().x, 0, 1e-4);
  }
  assert(rider.transform.position.y > 4, "the lift carried its rider up");
  simulation.dispose();
});

Deno.test("TAE6103, TAE6104 and TAE6105 are logged once and nothing is built", async () => {
  const logs = captureLogs();
  try {
    const simulation = await physicsTestRapierSimulation();
    const world = simulation.world;
    world.spawn({ rigidBody: { kind: "dynamic" } });
    const parent = world.spawn({ transform: {} });
    const child = physicsTestBox(world, { x: 0, y: 0, z: 0 }, { parent: { entity: parent.id } });
    const conflicted = world.spawn({
      transform: {},
      characterController: {},
      collider: { shape: { kind: "box" } },
    });
    simulation.step(3);
    const codes = logs.records.map((r) => r.code).filter((code) => code?.startsWith("TAE61"));
    assertEquals(codes.sort(), ["TAE6103", "TAE6104", "TAE6105"]);
    const backend = backendOf(simulation);
    assertEquals(backend.slotOf(child.id)?.body ?? null, null);
    assertEquals(backend.slotOf(conflicted.id)?.body ?? null, null);
    assertEquals(backend.stats.bodies, 0);
    world.remove(child, "parent"); // the refusal is retried when its cause goes away
    simulation.step(1);
    assert(backend.slotOf(child.id)?.body !== null);
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});

Deno.test("an ignored layer pair falls through: a pickup box passes the world floor", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const pickup = physicsTestBox(world, { x: 0, y: 1, z: 0 }, {
    collider: { shape: { kind: "box" }, layer: "pickup" },
  });
  const prop = physicsTestBox(world, { x: 3, y: 1, z: 0 });
  world.resource("physics").settle();
  simulation.step(60);
  assert(pickup.transform.position.y < -1);
  assertAlmostEquals(prop.transform.position.y, 0.5, 0.01);
  simulation.dispose();
});

Deno.test("every physics Component round-trips JSON (no Rapier handle in data)", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const box = physicsTestBox(world, { x: 0, y: 2, z: 0 }, { joint: { kind: "spherical" } });
  const character = world.spawn({
    transform: { position: { x: 3, y: 1, z: 0 } },
    characterController: {},
  });
  world.resource("physics").settle();
  simulation.step(10);
  const definitions = [
    RigidBody,
    Collider,
    Joint,
    CharacterController,
    CharacterState,
    CharacterIntent,
    PlatformPath,
  ];
  for (const entity of [box, character]) {
    for (const definition of definitions) {
      const data = (entity as unknown as Record<string, unknown>)[definition.name];
      if (data === undefined) continue;
      assertEquals(JSON.parse(JSON.stringify(data)), data, definition.name);
    }
  }
  assert(character.characterState !== undefined && character.characterIntent !== undefined);
  simulation.dispose();
});

Deno.test("despawning and respawning the same data rebuilds an identical body", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const box = physicsTestBox(world, { x: 1, y: 2, z: 3 }, {
    rigidBody: { kind: "dynamic", mass: 4, linearDamping: 0.5, gravityScale: 0 },
  });
  const backend = backendOf(simulation);
  const describe = (id: number) => {
    const body = backend.slotOf(id as typeof box.id)!.body!;
    return {
      t: body.translation(),
      mass: body.mass(),
      damping: body.linearDamping(),
      gravity: body.gravityScale(),
    };
  };
  const first = describe(box.id);
  const transform = structuredClone(box.transform);
  const collider = structuredClone(box.collider);
  const body = structuredClone(box.rigidBody);
  world.despawn(box);
  const again = world.spawn({ transform, rigidBody: body, collider });
  assertEquals(describe(again.id), first);
  simulation.dispose();
});
