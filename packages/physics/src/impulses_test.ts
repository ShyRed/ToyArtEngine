/**
 * Impulses, knockback and explosions (PHY-18; M02 contract §6.4): units, queueing until
 * physics.step, characters (impulse / mass, pushMass ignored; knockback with stun), explosion
 * falloff and ordering, TAE6107 and TAE6109.
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError, type ToyArtError, vec3 } from "@toyart/core";
import { applyImpulse, applyKnockback, explode } from "./impulses.ts";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "./testing/physics_test_plugin.ts";

Deno.test("applyImpulse on a dynamic body: N·s over mass, queued until the next physics.step", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const box = physicsTestBox(world, { x: 0, y: 5, z: 0 }, {
    rigidBody: { kind: "dynamic", mass: 2, gravityScale: 0 },
  });
  applyImpulse(world, box.id, { x: 4, y: 0, z: -2 });
  assertEquals(box.rigidBody.velocity.x, 0, "nothing happens before the step");
  simulation.step(1);
  assertAlmostEquals(box.rigidBody.velocity.x, 2, 1e-4);
  assertAlmostEquals(box.rigidBody.velocity.z, -1, 1e-4);
  applyKnockback(world, box.id, { x: 0, y: 3, z: 0 });
  simulation.step(1);
  assertAlmostEquals(box.rigidBody.velocity.y, 3, 1e-4, "knockback replaces the velocity");
  assertAlmostEquals(box.rigidBody.velocity.x, 0, 1e-4);
  simulation.dispose();
});

Deno.test("applyImpulse on a character: impulse / characterController.mass whatever pushMass is", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  for (const pushMass of [0, 80]) {
    const character = world.spawn({
      transform: { position: { x: pushMass, y: 20, z: 0 } },
      characterController: { mass: 40, pushMass, movement: { mode: "thirdPerson" } },
    });
    const state = character.characterState!;
    applyImpulse(world, character.id, { x: 80, y: 0, z: 40 });
    assertEquals(state.velocity.x, 2, "at once, in Component data");
    assertEquals(state.velocity.z, 1);
  }
  const lane = world.spawn({
    transform: { position: { x: 0, y: 30, z: 0 } },
    characterController: { mass: 40, movement: { mode: "platformer" } },
  });
  applyImpulse(world, lane.id, { x: 0, y: 0, z: 40 });
  assertEquals(lane.characterState!.velocity.z, 0, "a Z-locked character ignores Z");
  simulation.dispose();
});

Deno.test("an upward applyImpulse lifts a grounded character (spring, bounce pad)", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const character = world.spawn({
    transform: { position: { x: 0, y: 0.51, z: 0 } },
    characterController: { mass: 40 },
  });
  world.resource("physics").settle();
  simulation.step(5);
  const state = character.characterState!;
  assert(state.grounded);
  applyImpulse(world, character.id, { x: 0, y: 10 * 40, z: 0 });
  assertEquals(state.grounded, false, "left the ground at once");
  assertEquals(state.lastGroundedTick, -1, "no coyote jump afterwards");
  assertEquals(state.mode, "airborne");
  let highest = 0;
  for (let i = 0; i < 30; i++) {
    simulation.step(1);
    highest = Math.max(highest, character.transform!.position.y);
  }
  assert(highest > 1.5, `rose to ${highest}`);
  simulation.dispose();
});

Deno.test("applyKnockback on a character replaces its velocity and stuns it for stunSeconds", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const character = world.spawn({
    transform: { position: { x: 0, y: 1, z: 0 } },
    characterController: { movement: { mode: "topDown" } },
  });
  const state = character.characterState!;
  state.velocity.x = 9;
  state.jumping = true;
  applyKnockback(world, character.id, { x: -3, y: 4, z: 0 });
  assertEquals(state.velocity, { x: -3, y: 4, z: 0 });
  assertEquals(state.mode, "stunned");
  assertEquals(state.stunEndTick, simulation.time.tick + 15, "0.25 s at 60 Hz");
  assertEquals(state.jumping, false);
  applyKnockback(world, character.id, { x: 1, y: 0, z: 0 }, 0.5);
  assertEquals(state.stunEndTick, simulation.time.tick + 30);
  simulation.dispose();
});

Deno.test("explode: one overlap in ascending id order, linear falloff, upward bias, only movers", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world, -10);
  const boxes = [1, 2, 3].map((d) =>
    physicsTestBox(world, { x: d, y: 0, z: 0 }, {
      rigidBody: { kind: "dynamic", gravityScale: 0, mass: 1 },
      collider: { shape: { kind: "sphere", radius: 0.1 }, layer: "prop" },
    })
  );
  physicsTestBox(world, { x: -1, y: 0, z: 0 }, { rigidBody: { kind: "fixed" } });
  const trigger = world.spawn({
    transform: { position: { x: 0, y: 1, z: 0 } },
    collider: { shape: { kind: "box" }, sensor: true, layer: "trigger" },
  });
  const character = world.spawn({
    transform: { position: { x: 0, y: 0, z: 2 } },
    characterController: { movement: { mode: "thirdPerson" } },
  });
  world.resource("physics").settle();
  const affected = explode(world, { x: 0, y: 0, z: 0 }, {
    radius: 4,
    impulse: 8,
    characterSpeed: 10,
    upwardBias: 0,
  });
  assertEquals(affected, 4, "three boxes and the character; fixed body and trigger untouched");
  assertEquals(character.characterState!.mode, "stunned");
  assertAlmostEquals(character.characterState!.velocity.z, 5, 1e-6, "falloff 0.5 at 2 m of 4");
  simulation.step(1);
  const speeds = boxes.map((box) => vec3.length(box.rigidBody.velocity));
  assertAlmostEquals(speeds[0], 6, 0.01);
  assertAlmostEquals(speeds[1], 4, 0.01);
  assertAlmostEquals(speeds[2], 2, 0.01);
  assertAlmostEquals(boxes[0].rigidBody.velocity.y, 0, 1e-3, "no bias: purely radial");
  void trigger;
  const biased = explode(world, { x: 0, y: -0.5, z: 0 }, { radius: 4, impulse: 8 });
  assertEquals(biased, 4);
  simulation.dispose();
});

Deno.test("TAE6107 for a target without a dynamic body (once per Entity); TAE6109 for bad arguments", async () => {
  const logs = captureLogs();
  try {
    const simulation = await physicsTestRapierSimulation();
    const world = simulation.world;
    const fixed = physicsTestBox(world, { x: 0, y: 0, z: 0 }, { rigidBody: { kind: "fixed" } });
    const plain = world.spawn({ transform: {} });
    for (let i = 0; i < 3; i++) {
      applyImpulse(world, fixed.id, { x: 1, y: 0, z: 0 });
      applyKnockback(world, plain.id, { x: 1, y: 0, z: 0 });
      simulation.step(1);
    }
    assertEquals(logs.records.filter((r) => r.code === "TAE6107").length, 2);
    const impulse = assertThrows(() =>
      applyImpulse(world, fixed.id, { x: Number.NaN, y: 0, z: Infinity })
    ) as ToyArtError;
    assert(isToyArtError(impulse, "TAE6109"));
    assertEquals(impulse.problems.length, 2);
    const knock = assertThrows(() =>
      applyKnockback(world, fixed.id, { x: 0, y: 0, z: 0 }, -1)
    ) as ToyArtError;
    assert(isToyArtError(knock, "TAE6109"));
    const blast = assertThrows(() =>
      explode(world, { x: 0, y: 0, z: 0 }, { radius: 0, impulse: 1, stunSeconds: -1 })
    ) as ToyArtError;
    assertEquals(blast.problems.map((p) => p.path), ["options.radius", "options.stunSeconds"]);
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});
