/**
 * physics.debugWhileHeld (M08 §15.2): while Ticks are held the debug view is rebuilt every Frame
 * from the current Components (the stale Tick shapes are cleared); in Play Mode it does nothing.
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { definePlugin, defineSystem, type Simulation } from "@toyart/core";
import { physicsTestRapierSimulation } from "../testing/physics_test_plugin.ts";

/** What the render phase saw of the debug buffers in the last Frame. */
interface SeenBuffers {
  frameSegments: number;
  tickSegments: number;
  /** Mean X of the Frame segments' end points. */
  frameMeanX: number;
}

/** A render-phase System that records the debug buffers the way render reads them. */
function observer(seen: SeenBuffers) {
  return definePlugin({
    name: "debugObserver",
    systems: {
      read: defineSystem({
        phase: "render",
        run: (world) => {
          const { tick, frame } = world.resource("debugDraw").buffers;
          seen.frameSegments = frame.segmentCount;
          seen.tickSegments = tick.segmentCount;
          let sum = 0;
          for (let i = 0; i < frame.segmentCount; i++) {
            sum += frame.segmentPositions[i * 6] + frame.segmentPositions[i * 6 + 3];
          }
          seen.frameMeanX = frame.segmentCount === 0 ? 0 : sum / (2 * frame.segmentCount);
        },
      }),
    },
  });
}

async function setup(): Promise<{ simulation: Simulation; seen: SeenBuffers }> {
  const seen: SeenBuffers = { frameSegments: 0, tickSegments: 0, frameMeanX: 0 };
  const simulation = await physicsTestRapierSimulation({
    simulation: { debugDraw: true },
    plugins: [observer(seen)],
  });
  simulation.world.resource("physics").debugView = true;
  return { simulation, seen };
}

Deno.test("while Ticks are held the debug view follows edits every Frame", async () => {
  const { simulation, seen } = await setup();
  const world = simulation.world;
  const box = world.spawn({ transform: {}, collider: { shape: { kind: "box" } } });
  simulation.step(1);
  assertEquals(world.resource("debugDraw").buffers.tick.segmentCount, 12);

  const release = world.resource("time").hold("editor");
  box.transform.position.x = 5;
  const ticks = world.resource("time").tick;
  simulation.advance(1 / 60);
  assertEquals(world.resource("time").tick, ticks, "held: no Tick ran");
  assertEquals(seen.tickSegments, 0, "the last Tick's shapes are cleared");
  assertEquals(seen.frameSegments, 12);
  assertAlmostEquals(seen.frameMeanX, 5, 1e-4);

  box.transform.position.x = -2;
  simulation.advance(1 / 60);
  assertEquals(seen.frameSegments, 12);
  assertAlmostEquals(seen.frameMeanX, -2, 1e-4);

  release();
  simulation.dispose();
});

Deno.test("without a hold, or with the view off, nothing is drawn in the Frame lifetime", async () => {
  const { simulation, seen } = await setup();
  const world = simulation.world;
  world.spawn({ transform: {}, collider: { shape: { kind: "box" } } });
  simulation.advance(1 / 60);
  assertEquals(seen.frameSegments, 0, "Play Mode: physics.debugDraw draws per Tick only");

  const release = world.resource("time").hold("editor");
  world.resource("physics").debugView = false;
  simulation.advance(1 / 60);
  assertEquals(seen.frameSegments, 0);
  release();
  simulation.dispose();
});
