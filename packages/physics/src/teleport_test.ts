/**
 * Teleport (M02 contract §6.5): transform at once, the body at the next physics.sync; ground,
 * coyote and carry state cleared; velocities zeroed unless keepVelocity; TAE6109.
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, quat } from "@toyart/core";
import type { RapierBackend } from "./backend/rapier_backend.ts";
import type { PhysicsWorldState } from "./physics_world_state.ts";
import { teleport } from "./teleport.ts";
import { physicsTestBox, physicsTestRapierSimulation } from "./testing/physics_test_plugin.ts";

Deno.test("teleport writes transform at once and the body follows at the next sync", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const box = physicsTestBox(world, { x: 0, y: 0, z: 0 }, { rigidBody: { kind: "fixed" } });
  const backend = (world.resource("physics") as PhysicsWorldState).backend as RapierBackend;
  const body = backend.slotOf(box.id)!.body!;
  const turned = quat.fromYaw({ x: 0, y: 0, z: 0, w: 1 }, Math.PI / 2);
  teleport(world, box.id, { x: 5, y: 6, z: 7 }, { rotation: turned });
  assertEquals(box.transform.position, { x: 5, y: 6, z: 7 });
  assertEquals(body.translation().x, 0, "Rapier waits for physics.sync");
  simulation.step(1);
  assertAlmostEquals(body.translation().x, 5, 1e-5);
  assertAlmostEquals(body.rotation().y, turned.y, 1e-5);
  simulation.dispose();
});

Deno.test("velocities are zeroed unless keepVelocity", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const moving = (x: number) =>
    physicsTestBox(world, { x, y: 5, z: 0 }, {
      rigidBody: { kind: "dynamic", gravityScale: 0, velocity: { x: 0, y: 0, z: 3 } },
    });
  const zeroed = moving(0);
  const kept = moving(5);
  simulation.step(1);
  teleport(world, zeroed.id, { x: 0, y: 10, z: 0 });
  teleport(world, kept.id, { x: 5, y: 10, z: 0 }, { keepVelocity: true });
  simulation.step(1);
  assertEquals(zeroed.rigidBody.velocity.z, 0);
  assertAlmostEquals(kept.rigidBody.velocity.z, 3, 1e-4);
  assertAlmostEquals(kept.transform.position.z, 0.05, 1e-4);
  simulation.dispose();
});

Deno.test("teleporting a character clears ground, coyote, carry and jump state", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const character = world.spawn({
    transform: { position: { x: 0, y: 1, z: 0 } },
    characterController: { movement: { mode: "thirdPerson" } },
  });
  const state = character.characterState!;
  Object.assign(state, {
    grounded: true,
    ground: character.id,
    lastGroundedTick: 4,
    jumping: true,
    mode: "grounded",
  });
  state.platformVelocity.x = 2;
  state.velocity.x = 3;
  teleport(world, character.id, { x: 10, y: 2, z: 0 });
  assertEquals(state.grounded, false);
  assertEquals(state.ground, null);
  assertEquals(state.lastGroundedTick, -1);
  assertEquals(state.platformVelocity, { x: 0, y: 0, z: 0 });
  assertEquals(state.jumping, false);
  assertEquals(state.mode, "airborne");
  assertEquals(state.velocity.x, 0);
  state.mode = "stunned";
  teleport(world, character.id, { x: 11, y: 2, z: 0 });
  assertEquals(state.mode, "stunned", "a stun survives a teleport");
  simulation.step(1);
  assertAlmostEquals(character.transform.position.x, 11, 1e-4);
  simulation.dispose();
});

Deno.test("non-finite arguments throw TAE6109; Entities without physics just move", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const plain = world.spawn({ transform: {} });
  let thrown: unknown;
  try {
    teleport(world, plain.id, { x: Number.NaN, y: 0, z: 0 });
  } catch (error) {
    thrown = error;
  }
  assert(isToyArtError(thrown, "TAE6109"));
  assertThrows(() =>
    teleport(world, plain.id, { x: 0, y: 0, z: 0 }, {
      rotation: { x: 0, y: 0, z: 0, w: Infinity },
    })
  );
  teleport(world, plain.id, { x: 1, y: 2, z: 3 });
  assertEquals(plain.transform.position, { x: 1, y: 2, z: 3 });
  simulation.dispose();
});
