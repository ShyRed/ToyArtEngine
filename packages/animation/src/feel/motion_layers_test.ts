/**
 * The toy locomotion layer on animated Entities (ANI-05 interplay, M04 §13.5): skipped while the
 * Entity has an `animator` (no hop on top of the walk clips, runtime fields untouched, TAE5011
 * logged once per Entity), re-enabled when the `animator` goes, whatever the order Components were
 * added in.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  captureLogs,
  definePlugin,
  defineSystem,
  type Entity,
  type Simulation,
} from "@toyart/core";
import { animatorSimulation } from "../animator/animator_test_support.ts";

/** Moves every toyLocomotion Entity 2 m/s along x. */
const walk = definePlugin({
  name: "walkToys",
  systems: {
    walk: defineSystem({
      phase: "tick",
      queries: { toys: { with: ["transform", "toyLocomotion"] } },
      run(_world, ctx) {
        for (const toy of ctx.queries.toys.entities) toy.transform.position.x += 2 * ctx.dt;
      },
    }),
  },
});

function feelOf(sim: Simulation, toy: Entity) {
  const entity = sim.world.get(toy.id)!;
  return { pose: entity.feelPose!, locomotion: entity.toyLocomotion! };
}

for (const order of ["animator first", "toyLocomotion first"] as const) {
  Deno.test(`hop is skipped with an animator (${order}); TAE5011 once; removal re-enables it`, () => {
    const { sim } = animatorSimulation({ plugins: [walk], style: "storybook" });
    const logs = captureLogs();
    try {
      const toy = order === "animator first"
        ? sim.world.spawn({ transform: {}, animator: { graph: "anim.windup-toy" } })
        : sim.world.spawn({ transform: {}, toyLocomotion: { style: "hop" } });
      if (order === "animator first") sim.world.add(toy, "toyLocomotion", { style: "hop" });
      else sim.world.add(toy, "animator", { graph: "anim.windup-toy" });
      sim.step(60);
      const { pose, locomotion } = feelOf(sim, toy);
      assertEquals(pose.position.y, 0, "no hop lift");
      assertEquals(pose.scale.y, 1, "no contact squash");
      assertEquals(locomotion.phase, 0, "runtime fields keep their values");
      assertEquals(locomotion.lastPosition.x, 0);
      const warnings = logs.records.filter((record) => record.code === "TAE5011");
      assertEquals(warnings.length, 1);
      assertEquals(warnings[0].level, "warn");

      sim.world.remove(toy, "animator");
      sim.step(30);
      assert(feelOf(sim, toy).locomotion.phase > 0, "the layer runs again");
      assert(feelOf(sim, toy).pose.position.y > 0 || feelOf(sim, toy).pose.scale.y !== 1);
    } finally {
      logs.dispose();
    }
  });
}

Deno.test("waddle and roll are skipped the same way", () => {
  const { sim } = animatorSimulation({ plugins: [walk] });
  const logs = captureLogs();
  const waddle = sim.world.spawn({
    transform: {},
    toyLocomotion: { style: "waddle" },
    animator: { graph: "anim.windup-toy" },
  });
  const roll = sim.world.spawn({
    transform: {},
    toyLocomotion: { style: "roll" },
    animator: { graph: "anim.windup-toy" },
  });
  sim.step(30);
  assertEquals(feelOf(sim, waddle).pose.rotationDeg.z, 0);
  assertEquals(feelOf(sim, roll).pose.rotationDeg.x, 0);
  assertEquals(feelOf(sim, roll).locomotion.phase, 0);
  assertEquals(logs.records.filter((record) => record.code === "TAE5011").length, 2);
  logs.dispose();
});
