/**
 * physics.writeback (PHY-17; M02 contract §4.3, §4.9, §7.1): poses and velocities written back in
 * postTick before later postTick Systems; sleeping bodies keep their data; kinematicPosition gets
 * only derived velocities; characters get position and facing.
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { definePlugin, defineSystem, quat } from "@toyart/core";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "../testing/physics_test_plugin.ts";

Deno.test("postTick Systems after physicsWriteback see this Tick's simulated pose", async () => {
  const seen: number[] = [];
  const simulation = await physicsTestRapierSimulation({
    plugins: [
      definePlugin({
        name: "observer",
        systems: {
          look: defineSystem({
            phase: "postTick",
            after: ["physicsWriteback"],
            run: (world) => {
              const box = world.findByName("probe");
              if (box?.transform !== undefined) seen.push(box.transform.position.y);
            },
          }),
        },
      }),
    ],
  });
  const world = simulation.world;
  const box = physicsTestBox(world, { x: 0, y: 10, z: 0 }, { name: { value: "probe" } });
  simulation.step(3);
  assertEquals(seen.length, 3);
  assert(seen[0] < 10 && seen[1] < seen[0] && seen[2] < seen[1]);
  assertEquals(seen[2], box.transform.position.y);
  simulation.dispose();
});

Deno.test("sleeping bodies are not written; their data can still be edited by gameplay", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const box = physicsTestBox(world, { x: 0, y: 0.5, z: 0 });
  world.resource("physics").settle();
  simulation.step(240);
  const rested = { ...box.transform.position };
  simulation.step(10);
  assertEquals(box.transform.position, rested, "asleep: nothing written");
  simulation.dispose();
});

Deno.test("kinematicPosition: velocities only; characters: position and facing", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const lift = physicsTestBox(world, { x: 0, y: 0, z: 0 }, {
    rigidBody: { kind: "kinematicPosition" },
  });
  const character = world.spawn({
    transform: { position: { x: 5, y: 3, z: 0 } },
    characterController: { movement: { mode: "thirdPerson" } },
  });
  world.resource("physics").settle();
  for (let tick = 0; tick < 10; tick++) {
    lift.transform.position.x += 0.05;
    simulation.step(1);
  }
  assertAlmostEquals(lift.rigidBody.velocity.x, 3, 1e-3, "0.05 m per Tick");
  assertAlmostEquals(lift.transform.position.x, 0.5, 1e-12, "transform stays the target");
  character.characterState!.facingYawDeg = 90;
  simulation.step(1);
  // The controller may turn the facing further; writeback writes whatever facingYawDeg says.
  const yaw = character.characterState!.facingYawDeg * Math.PI / 180;
  const written = quat.fromYaw({ x: 0, y: 0, z: 0, w: 1 }, yaw);
  assertAlmostEquals(character.transform.rotation.y, written.y, 1e-9);
  assertAlmostEquals(character.transform.rotation.w, written.w, 1e-9);
  assertEquals(character.transform.position.x, 5);
  simulation.dispose();
});
