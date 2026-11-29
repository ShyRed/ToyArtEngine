/**
 * System `animation.animator` (ANI-04, ANI-05, ANI-06, D11; M04 §13.3): params from source
 * Components, blend rows and phase sync, crossfade rows, footstep events from the dominant clip,
 * TAE5006 for an unavailable graph, and determinism (two Games with the same inputs hash equal over
 * `animator` and `animatorPose` every Tick).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  captureLogs,
  definePlugin,
  defineSystem,
  type Entity,
  hashWorld,
  type Simulation,
} from "@toyart/core";
import { blend1dWeights, blendPointRate } from "./blend_spaces.ts";
import { animatorSimulation } from "./animator_test_support.ts";

const DT = 1 / 60;

/** Spawns a wind-up toy driven by `animatorTestMover`. */
function spawnToy(sim: Simulation, velocityX = 0): Entity {
  return sim.world.spawn({
    animator: { graph: "anim.windup-toy" },
    animatorTestMover: { velocity: { x: velocityX, y: 0, z: 0 } },
  });
}

function poseOf(sim: Simulation, entity: Entity) {
  const pose = sim.world.get(entity.id)?.animatorPose;
  assert(pose !== undefined, "animatorPose");
  return pose;
}

/** The live rows as [clip, weight] (weight > 0). */
function liveRows(sim: Simulation, entity: Entity): [string, number][] {
  return poseOf(sim, entity).poses.filter((row) => row.weight > 0).map((row) => [
    row.clip,
    Math.round(row.weight * 1e9) / 1e9,
  ]);
}

Deno.test("an animator binds at spawn: params and morph keys, 4 layers, 8 rows, entry state", () => {
  const { sim } = animatorSimulation();
  const toy = spawnToy(sim);
  const pose = poseOf(sim, toy);
  assertEquals(Object.keys(pose.params), ["speed", "grounded"]);
  assertEquals({ ...pose.params }, { speed: 0, grounded: 1 });
  assertEquals({ ...pose.morphs }, { "eyes-closed": 0 });
  assertEquals(pose.layers.length, 4);
  assertEquals(pose.poses.length, 8);
  assertEquals(pose.layers.map((layer) => layer.state), ["locomotion", "", "", ""]);
  assertEquals(JSON.parse(JSON.stringify(pose.params)), { speed: 0, grounded: 1 });
});

Deno.test("blend rows follow the sourced speed: weights = blend1dWeights, time = phase · duration", () => {
  const { sim } = animatorSimulation();
  const toy = spawnToy(sim, 3.5);
  sim.step(1);
  const pose = poseOf(sim, toy);
  assertAlmostEquals(pose.params.speed, 3.5, 1e-12);
  const expected = new Float64Array(3);
  blend1dWeights([0, 2, 5], 3.5, expected);
  assertEquals(pose.poses.slice(0, 3).map((row) => row.clip), ["idle", "walk", "run"]);
  for (let i = 0; i < 3; i++) assertAlmostEquals(pose.poses[i].weight, expected[i], 1e-12);
  const advance = 0.5 * blendPointRate(3.5, 2) / 1 + 0.5 * blendPointRate(3.5, 5) / 0.6;
  assertAlmostEquals(pose.layers[0].phase, advance * DT, 1e-12);
  assertAlmostEquals(pose.poses[1].time, pose.layers[0].phase * 1, 1e-12);
  assertAlmostEquals(pose.poses[2].time, pose.layers[0].phase * 0.6, 1e-12, "phase-synced");
  assertEquals(pose.poses.slice(3).every((row) => row.weight === 0), true);
});

Deno.test("a jump crossfades locomotion out and air in; row weights always sum to 1", () => {
  const { sim } = animatorSimulation();
  const toy = spawnToy(sim, 1);
  sim.step(5);
  sim.world.get(toy.id)!.animatorTestMover!.grounded = false;
  for (let i = 0; i < 8; i++) {
    sim.step(1);
    const sum = poseOf(sim, toy).poses.reduce((total, row) => total + row.weight, 0);
    assertAlmostEquals(sum, 1, 1e-9);
  }
  assertEquals(poseOf(sim, toy).layers[0].state, "air");
  assertEquals(liveRows(sim, toy), [["jump-air", 1]], "fade over after 6 Ticks");
});

Deno.test("footstep events come from the dominant clip, in time order, with entity and layer", () => {
  const { sim } = animatorSimulation();
  const toy = spawnToy(sim, 2);
  const reader = sim.world.events.reader("animationEvent");
  sim.step(60);
  const events = reader.read().map((event) => ({ ...event }));
  reader.dispose();
  assertEquals(events.length, 2, "walk at its native speed: one cycle per second, two footsteps");
  for (const event of events) {
    assertEquals(event, { entity: toy.id, name: "footstep", clip: "walk", layer: 0 });
  }
});

Deno.test("an unknown graph logs TAE5006 once per Entity and keeps weight-0 rows", () => {
  const { sim } = animatorSimulation();
  const logs = captureLogs();
  try {
    const toy = sim.world.spawn({
      animator: { graph: "anim.missing" },
      uid: { value: "lost-toy" },
    });
    sim.step(5);
    const errors = logs.records.filter((record) => record.code === "TAE5006");
    assertEquals(errors.length, 1);
    assert(errors[0].message.includes('"lost-toy"'), errors[0].message);
    assert(errors[0].message.includes("anim.missing"), errors[0].message);
    assertEquals(poseOf(sim, toy).poses.every((row) => row.weight === 0), true);
  } finally {
    logs.dispose();
  }
});

Deno.test("events of several Entities are emitted in ascending EntityId", () => {
  const { sim } = animatorSimulation();
  const first = spawnToy(sim, 2);
  const second = spawnToy(sim, 2);
  // Re-adding the first Entity's animator moves it to the end of the query's list.
  sim.world.remove(first, "animator");
  sim.world.add(first, "animator", { graph: "anim.windup-toy" });
  const reader = sim.world.events.reader("animationEvent");
  sim.step(16);
  const ids = reader.read().map((event) => event.entity);
  reader.dispose();
  assertEquals(ids, [first.id, second.id]);
});

/** Moves every mover on a deterministic speed curve and toggles grounded (hops). */
const drive = definePlugin({
  name: "animatorDrive",
  systems: {
    drive: defineSystem({
      phase: "tick",
      queries: { movers: { with: ["animatorTestMover"] } },
      run(_world, ctx) {
        const tick = ctx.time.tick;
        for (const [i, mover] of ctx.queries.movers.entities.entries()) {
          mover.animatorTestMover.velocity.x = 3 + 3 * Math.sin(tick * 0.05 + i);
          mover.animatorTestMover.grounded = (tick + i * 7) % 90 > 20;
        }
      },
    }),
  },
});

Deno.test("D11: two Games with the same inputs hash equal over animator and animatorPose", () => {
  const games = [0, 1].map(() => animatorSimulation({ plugins: [drive], seed: 9 }).sim);
  for (const sim of games) for (let i = 0; i < 5; i++) spawnToy(sim);
  const components = ["animator", "animatorPose"] as const;
  for (let tick = 0; tick < 300; tick++) {
    for (const sim of games) sim.step(1);
    assertEquals(
      hashWorld(games[0].world, { components }),
      hashWorld(games[1].world, { components }),
      `Tick ${tick}`,
    );
  }
  const states = new Set(games[0].world.entities.map((e) => e.animatorPose?.layers[0].state));
  assert(states.size >= 1);
});
