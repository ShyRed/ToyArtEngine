/**
 * Physics benches (M02 contract §15.4 item 5; `deno task bench`, report only): one `step(1)` with
 * 200 and 1,000 dynamic boxes, with 50 characters among 200 boxes, and 1,000 rays per call.
 * Reference (VERIFIED): 200 awake boxes ≈ 0.85 ms per world.step.
 *
 * @module
 */

import type { Simulation } from "@toyart/core";
import { physicsTestFloor, physicsTestRapierSimulation } from "./testing/physics_test_plugin.ts";

async function boxes(count: number, characters = 0): Promise<Simulation> {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  physicsTestFloor(world, 0, 200);
  const side = Math.ceil(Math.sqrt(count));
  for (let i = 0; i < count; i++) {
    world.spawn({
      transform: {
        position: {
          x: (i % side) * 1.2 - side * 0.6,
          y: 0.5 + Math.floor(i / side) * 0.01,
          z: Math.floor(i / side) * 1.2 - side * 0.6,
        },
      },
      rigidBody: { kind: "dynamic", canSleep: false },
      collider: { shape: { kind: "box" }, layer: "prop" },
    });
  }
  for (let i = 0; i < characters; i++) {
    world.spawn({
      transform: { position: { x: (i % 10) * 3 - 15, y: 1, z: 40 + Math.floor(i / 10) * 3 } },
      characterController: { movement: { mode: "thirdPerson" } },
      characterIntent: { move: { x: 1, y: 0 } },
    });
  }
  world.resource("physics").settle();
  simulation.step(60);
  return simulation;
}

const awake200 = await boxes(200);
const awake1000 = await boxes(1000);
const crowd = await boxes(200, 50);

Deno.bench("step(1), 200 awake boxes", { group: "physics" }, () => awake200.step(1));
Deno.bench("step(1), 1,000 awake boxes", { group: "physics" }, () => awake1000.step(1));
Deno.bench("step(1), 50 characters among 200 boxes", { group: "physics" }, () => crowd.step(1));

const physics = awake200.world.resource("physics");
const down = { x: 0, y: -1, z: 0 };
const origin = { x: 0, y: 10, z: 0 };
Deno.bench("1,000 raycasts", { group: "queries" }, () => {
  for (let i = 0; i < 1000; i++) {
    origin.x = (i % 40) - 20;
    origin.z = Math.floor(i / 40) - 12;
    physics.raycast(origin, down, 20);
  }
});
