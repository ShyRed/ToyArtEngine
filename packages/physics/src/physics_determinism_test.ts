/**
 * Determinism (invariant P8; M02 contract §1): two Games with the same Seed, Plugins, scene and
 * injected input reach the same `hashWorld` after 600 Ticks with blocks, characters and moving
 * platforms, whatever the `step(n)` chunking.
 */

import { assertEquals } from "@std/assert";
import { definePlugin, defineSystem, hashWorld, type Simulation } from "@toyart/core";
import { explode } from "./impulses.ts";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "./testing/physics_test_plugin.ts";

/** Scripted input: characters run back and forth and jump on a fixed Tick pattern; one blast. */
const script = definePlugin({
  name: "script",
  systems: {
    drive: defineSystem({
      queries: { characters: { with: ["characterIntent"] } },
      run: (world, ctx) => {
        const tick = ctx.time.tick;
        for (const entity of ctx.queries.characters) {
          const intent = entity.characterIntent;
          intent.move.x = Math.floor(tick / 90) % 2 === 0 ? 1 : -1;
          intent.jump = tick % 45 < 10;
          if (tick % 45 === 0) intent.jumpPressedTick = tick;
        }
        if (tick === 200) {
          explode(world, { x: 0, y: 0, z: 0 }, { radius: 6, impulse: 20, characterSpeed: 8 });
        }
      },
    }),
  },
});

async function scene(): Promise<Simulation> {
  const simulation = await physicsTestRapierSimulation({ plugins: [script] });
  const world = simulation.world;
  physicsTestFloor(world, 0, 60);
  for (let i = 0; i < 40; i++) {
    physicsTestBox(world, { x: (i % 8) - 4, y: 0.5 + Math.floor(i / 8) * 1.02, z: (i % 3) - 1 });
  }
  world.spawn({
    transform: { position: { x: 6, y: 1, z: 0 } },
    collider: { shape: { kind: "box", size: { x: 3, y: 0.3, z: 3 } } },
    rigidBody: { kind: "kinematicPosition" },
    platformPath: {
      points: [{ x: 6, y: 1, z: 0 }, { x: 6, y: 4, z: 0 }, { x: 10, y: 4, z: 0 }],
      mode: "pingPong",
      spinDegPerS: { x: 0, y: 30, z: 0 },
    },
  });
  for (const [x, mode] of [[-8, "platformer"], [8, "thirdPerson"], [0, "topDown"]] as const) {
    world.spawn({
      transform: { position: { x, y: 1, z: 4 } },
      characterController: { movement: { mode } },
    });
  }
  world.resource("physics").settle();
  return simulation;
}

Deno.test("two Games with the same injection hash identically over 600 Ticks, any chunking", async () => {
  const a = await scene();
  const b = await scene();
  a.step(600);
  for (let i = 0; i < 600; i += 7) b.step(Math.min(7, 600 - i));
  assertEquals(hashWorld(b.world), hashWorld(a.world));
  a.dispose();
  b.dispose();
});
