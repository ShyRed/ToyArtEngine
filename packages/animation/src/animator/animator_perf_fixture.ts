/**
 * Shared fixture of the `animation.animator` bench and allocation gate (M04 §17.5, §17.6): animated
 * wind-up toys on the §13.2 graph without its events (blend1d, transitions, blink), driven by a
 * speed curve and periodic hops so every state and crossfade runs (not exported by mod.ts).
 *
 * @module
 */

import { definePlugin, defineSystem, type Simulation } from "@toyart/core";
import { animatorSimulation, windupGraph } from "./animator_test_support.ts";

/** Moves every toy on a speed curve and makes it hop every 1.5 s (staggered). */
const driveToys = defineSystem({
  phase: "tick",
  doc: "Drives the fixture toys' speed and grounded flags each Tick.",
  queries: { toys: { with: ["animatorTestMover"] } },
  run(_world, ctx) {
    const toys = ctx.queries.toys.entities;
    const tick = ctx.time.tick;
    for (let i = 0; i < toys.length; i++) {
      const mover = toys[i].animatorTestMover;
      mover.velocity.x = 3 + 3 * Math.sin(tick * 0.03 + i);
      mover.velocity.z = 1 + Math.cos(tick * 0.02 + i);
      mover.grounded = (tick + i * 7) % 120 > 45;
    }
  },
});

/** `count` animated toys (graph without events; every other one steps at 12 fps), Storybook style. */
export function simulationWithAnimatedToys(count: number): Simulation {
  const { events: _events, ...graph } = windupGraph("animatorTestMover");
  const { sim } = animatorSimulation({
    graphs: [graph],
    style: "storybook",
    plugins: [definePlugin({ name: "animatorFixture", systems: { drive: driveToys } })],
  });
  for (let i = 0; i < count; i++) {
    sim.world.spawn({
      animator: { graph: "anim.windup-toy", speed: 0.8 + (i % 5) * 0.1, steppingFps: i % 2 * 12 },
      animatorTestMover: {},
      uid: { value: `toy-${i}` },
    });
  }
  return sim;
}
