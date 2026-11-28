/**
 * Collider materials (PHY-03; M02 contract §4.4): friction combine rules (min vs average) and
 * restitution, applied at build and in place.
 */

import { assert, assertAlmostEquals } from "@std/assert";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "./testing/physics_test_plugin.ts";

Deno.test("friction combine: average with a frictionless floor still grips, min slides", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const floor = physicsTestFloor(world, 0, 200);
  floor.collider.friction = 0;
  const gripping = physicsTestBox(world, { x: 0, y: 0.5, z: -5 }, {
    rigidBody: { kind: "dynamic", velocity: { x: 5, y: 0, z: 0 } },
    collider: { shape: { kind: "box" }, layer: "prop", friction: 1, frictionCombine: "average" },
  });
  const sliding = physicsTestBox(world, { x: 0, y: 0.5, z: 5 }, {
    rigidBody: { kind: "dynamic", velocity: { x: 5, y: 0, z: 0 } },
    collider: { shape: { kind: "box" }, layer: "prop", friction: 1, frictionCombine: "min" },
  });
  simulation.step(1); // the floor's friction change applies in place
  simulation.step(60);
  assert(gripping.rigidBody.velocity.x < 1, `average grips (${gripping.rigidBody.velocity.x})`);
  assertAlmostEquals(sliding.rigidBody.velocity.x, 5, 0.05);
  simulation.dispose();
});

Deno.test("restitution: a bouncy ball bounces, a dead one does not", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world);
  const ball = (x: number, restitution: number) =>
    physicsTestBox(world, { x, y: 3, z: 0 }, {
      collider: {
        shape: { kind: "sphere", radius: 0.5 },
        layer: "prop",
        restitution,
        restitutionCombine: "max",
      },
    });
  const bouncy = ball(0, 0.9);
  const dead = ball(3, 0);
  world.resource("physics").settle();
  let bouncyPeak = 0;
  let deadPeak = 0;
  let falling = true;
  for (let tick = 0; tick < 150; tick++) {
    simulation.step(1);
    if (bouncy.rigidBody.velocity.y > 0) falling = false;
    if (!falling) {
      bouncyPeak = Math.max(bouncyPeak, bouncy.transform.position.y);
      deadPeak = Math.max(deadPeak, dead.transform.position.y);
    }
  }
  assert(bouncyPeak > 2, `bouncy peak ${bouncyPeak}`);
  assert(deadPeak < 0.6, `dead peak ${deadPeak}`);
  simulation.dispose();
});
