/**
 * Lifecycle (PHY-01; M02 contract §4.11, §7.3): settle makes Level colliders visible before Tick 0,
 * reset refuses while physics Entities exist (TAE6005) and both run outside phases only (TAE1110),
 * loading the same Level twice gives the same World hash, and a one-way collider with a dynamic box
 * in the narrow phase settles and steps without throwing.
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import {
  definePlugin,
  defineSystem,
  hashWorld,
  isToyArtError,
  type Simulation,
  type ToyArtError,
  type World,
} from "@toyart/core";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "./testing/physics_test_plugin.ts";

/** What engine's loadLevel does around physics: despawn all, flush, reset, spawn, settle. */
function loadLevel(world: World, spawn: (world: World) => void): void {
  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();
  world.resource("physics").reset();
  spawn(world);
  world.resource("physics").settle();
}

function stackLevel(world: World): void {
  physicsTestFloor(world);
  for (let i = 0; i < 5; i++) physicsTestBox(world, { x: i * 0.1, y: 0.5 + i * 1.01, z: 0 });
  world.spawn({
    transform: { position: { x: 4, y: 0.1, z: 0 } },
    collider: {
      shape: { kind: "box", size: { x: 2, y: 2, z: 2 } },
      sensor: true,
      layer: "trigger",
    },
  });
}

Deno.test("settle: queries hit Level colliders before Tick 0", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const physics = world.resource("physics");
  const floor = physicsTestFloor(world);
  assertEquals(physics.raycast({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 10), null);
  physics.settle();
  assertEquals(physics.raycast({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 10)?.entity, floor.id);
  assertEquals(simulation.time.tick, 0);
  simulation.dispose();
});

Deno.test("reset throws TAE6005 while physics Entities exist; both helpers refuse inside phases", async () => {
  const simulation = await physicsTestRapierSimulation({
    plugins: [
      definePlugin({
        name: "phaseProbe",
        systems: {
          probe: defineSystem({
            run: (world) => {
              const errors: unknown[] = [];
              for (
                const call of [
                  () => world.resource("physics").settle(),
                  () => world.resource("physics").reset(),
                ]
              ) {
                try {
                  call();
                } catch (error) {
                  errors.push(error);
                }
              }
              (world as unknown as { probed: unknown[] }).probed = errors;
            },
          }),
        },
      }),
    ],
  });
  const world = simulation.world;
  const box = physicsTestBox(world, { x: 0, y: 0, z: 0 });
  const error = assertThrows(() => world.resource("physics").reset()) as ToyArtError;
  assert(isToyArtError(error, "TAE6005"));
  simulation.step(1);
  const probed = (world as unknown as { probed: unknown[] }).probed;
  assertEquals(probed.length, 2);
  assert(probed.every((e) => isToyArtError(e, "TAE1110")));
  world.despawn(box);
  world.resource("physics").reset();
  assertEquals(world.resource("physics").stats.steps, 0, "a fresh World");
  simulation.dispose();
});

Deno.test("loading the same Level twice gives the same state and hash; dynamic bodies get one more step", async () => {
  // EntityIds keep counting across loads, so the second load's hash is compared with the second
  // load of a fresh Game, and the loads of one Game are compared Component by Component.
  const run = async (): Promise<{ hashes: number[]; poses: string[]; simulation: Simulation }> => {
    const simulation = await physicsTestRapierSimulation();
    const hashes: number[] = [];
    const poses: string[] = [];
    for (let load = 0; load < 2; load++) {
      loadLevel(simulation.world, stackLevel);
      simulation.step(90);
      hashes.push(hashWorld(simulation.world));
      poses.push(JSON.stringify(simulation.world.entities.map((e) => [e.transform, e.rigidBody])));
      assertEquals(simulation.world.resource("physics").stats.steps, 91, "Ticks + the settle step");
    }
    return { hashes, poses, simulation };
  };
  const first = await run();
  assertEquals(first.poses[1], first.poses[0], "a reset World replays the Level bit-identically");
  const second = await run();
  assertEquals(second.hashes, first.hashes, "a fresh Game agrees load by load");
  first.simulation.dispose();
  second.simulation.dispose();
});

Deno.test("settle and the next Ticks with a dynamic box on a one-way collider: no throw, it rests", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  world.spawn({
    transform: { position: { x: 0, y: 0.9, z: 0 } },
    collider: { shape: { kind: "box", size: { x: 3, y: 0.2, z: 3 } }, oneWay: true },
  });
  const box = physicsTestBox(world, { x: 0, y: 1.49, z: 0 }); // touching: in the narrow phase
  world.resource("physics").settle();
  simulation.step(120);
  assertAlmostEquals(box.transform.position.y, 1.5, 0.02);
  simulation.dispose();
});
