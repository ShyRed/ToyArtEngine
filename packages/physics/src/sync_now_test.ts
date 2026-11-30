/**
 * `physics.syncNow()` and `physics.layerNames` (M08 §15.2): Component edits reach the physics world
 * without a step; the call is refused inside phases (TAE1110).
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { definePlugin, defineSystem, isToyArtError } from "@toyart/core";
import type { PhysicsWorldState } from "./physics_world_state.ts";
import { drawPhysicsDebug } from "./systems/debug_system.ts";
import { physicsTestRapierSimulation } from "./testing/physics_test_plugin.ts";

Deno.test("syncNow applies a moved collider without stepping", async () => {
  const simulation = await physicsTestRapierSimulation({ simulation: { debugDraw: true } });
  const world = simulation.world;
  const physics = world.resource("physics");
  const box = world.spawn({ transform: {}, collider: { shape: { kind: "box" } } });
  simulation.step(1);
  const steps = physics.stats.steps;
  box.transform.position.x = 3;
  physics.syncNow();
  assertEquals(physics.stats.steps, steps, "no step");

  // The collider pose Rapier holds is the new one (read through the debug view's visitor).
  const debug = world.resource("debugDraw");
  drawPhysicsDebug(world, physics as PhysicsWorldState, debug, 0);
  const frame = debug.buffers.frame;
  assertEquals(frame.segmentCount, 12);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += frame.segmentPositions[i * 6] + frame.segmentPositions[i * 6 + 3];
  }
  assertAlmostEquals(sum / 24, 3, 1e-4);
  simulation.dispose();
});

Deno.test("syncNow inside a phase is TAE1110; layerNames lists the layers in bit order", async () => {
  let error: unknown = null;
  const probe = definePlugin({
    name: "probe",
    systems: {
      call: defineSystem({
        run: (world) => {
          try {
            world.resource("physics").syncNow();
          } catch (cause) {
            error = cause;
          }
        },
      }),
    },
  });
  const simulation = await physicsTestRapierSimulation({
    plugins: [probe],
    physics: { layers: ["water"] },
  });
  simulation.step(1);
  assert(isToyArtError(error, "TAE1110"), String(error));
  const physics = simulation.world.resource("physics");
  assertEquals(physics.layerNames, physics.layers);
  assertEquals(physics.layerNames.at(-1), "water");
  simulation.dispose();
});
