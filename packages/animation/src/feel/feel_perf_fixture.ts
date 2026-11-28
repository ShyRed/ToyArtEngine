/**
 * Shared fixture of the `animation.feel` bench and allocation gate (M03 contract §16.5, §16.6):
 * 200 moving Entities with every feel Component and squash triggers every Tick (not exported by
 * mod.ts).
 *
 * @module
 */

import { createSimulation, definePlugin, defineSystem, type Simulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { animationPlugin } from "../animation_plugin.ts";
import { playCutout, squash, type SquashKind } from "./feel_triggers.ts";

/** Kinds the fixture cycles through (pickup last, so most toys keep their size). */
const KINDS: readonly SquashKind[] = ["land", "jump", "anticipate", "impact"];

/** Moves every toy on a circle with a bounce, and triggers squashes and cutout flutters. */
const driveToys = defineSystem({
  phase: "tick",
  doc: "Moves the fixture toys and triggers feel each Tick.",
  queries: { toys: { with: ["transform", "squash"] } },
  run(world, ctx) {
    const toys = ctx.queries.toys.entities;
    const t = ctx.time.elapsed;
    const tick = ctx.time.tick;
    for (let i = 0; i < toys.length; i++) {
      const position = toys[i].transform.position;
      const angle = t * 2 + i;
      position.x = Math.cos(angle) * 3 + i;
      position.z = Math.sin(angle) * 3;
      position.y = Math.abs(Math.sin(t * 3 + i)) * 2;
    }
    // Eight triggers per Tick, rotating over the toys and kinds.
    for (let k = 0; k < 8; k++) {
      const index = (tick * 8 + k) % toys.length;
      squash(world, toys[index], KINDS[(tick + k) % KINDS.length], 0.8);
    }
    if (tick % 30 === 0) playCutout(world, toys[tick % toys.length], "flutter");
  },
});

/** 200 Entities with all seven feel Components (and feelPose), Storybook style, moving each Tick. */
export function simulationWith200FeelToys(): Simulation {
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "storybook" }),
      animationPlugin,
      definePlugin({ name: "feelFixture", systems: { drive: driveToys } }),
    ],
  });
  const styles = ["hop", "waddle", "roll"] as const;
  for (let i = 0; i < 200; i++) {
    sim.world.spawn({
      transform: { position: { x: i, y: 0, z: 0 } },
      squash: {},
      lean: {},
      jiggle: {},
      idleMotion: { sway: true, bob: true, spin: i % 2 === 0, pulse: i % 3 === 0 },
      followThrough: {},
      toyLocomotion: { style: styles[i % styles.length] },
      cutoutMotion: {},
    });
  }
  return sim;
}
