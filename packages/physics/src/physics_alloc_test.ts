/**
 * PERF-05 gate with the fake backend (M02 contract §15.4 item 1, in `deno task test:alloc`): 200
 * dynamic bodies, 2 characters with script intent running back and forth and jumping on a fixed
 * Tick pattern, 1 platform with a path and spin; `step(1)` allocates nothing in `physics.sync`,
 * `physics.controllers` (the whole feel state machine), the step System's bookkeeping, event
 * sorting with empty buffers and `physics.writeback`. Procedure and limits as M01 §14.3
 * (`assertNoAllocation`). Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`.
 *
 * Jumps and landings are timed so that none falls inside the measured window: character event
 * payloads are allocated per emit like every M01 event (§4.8 rule 7), the rest of the machine is
 * not.
 *
 * A second gate covers the query argument checks: valid `raycast`, `shapeCast` and `overlap`
 * calls allocate nothing before they reach the backend (the follow and orbit cameras call
 * `shapeCast` every Frame).
 *
 * @module
 */

import { assert } from "@std/assert";
import { definePlugin, defineSystem, type EntityId, type Simulation } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { physicsTestSimulation } from "./testing/physics_test_plugin.ts";

/** The intent script runs back and forth; it jumps only in Ticks below this (warm-up). */
const JUMPS_BEFORE_TICK = 19_500;
const WARM_UP = 20_000;

/** A tick System writing the two characters' intent: turn every 120 Ticks, jump every 90 (warm-up only). */
const scriptPlugin = definePlugin({
  name: "allocScript",
  systems: {
    intent: defineSystem({
      phase: "tick",
      queries: { characters: { with: ["characterIntent"] } },
      run(_world, ctx) {
        const tick = ctx.time.tick;
        const direction = Math.floor(tick / 120) % 2 === 0 ? 1 : -1;
        for (const entity of ctx.queries.characters) {
          const intent = entity.characterIntent;
          intent.move.x = direction;
          if (tick < JUMPS_BEFORE_TICK && tick % 90 === 0) intent.jumpPressedTick = tick;
          intent.jump = tick % 90 < 10;
        }
      },
    }),
  },
});

async function allocScene(): Promise<Simulation> {
  const simulation = await physicsTestSimulation({ plugins: [scriptPlugin], load: true });
  const world = simulation.world;
  for (let i = 0; i < 200; i++) {
    world.spawn({
      transform: { position: { x: (i % 20) * 1.5 - 15, y: 5 + Math.floor(i / 20) * 1.5, z: 6 } },
      rigidBody: { kind: "dynamic", canSleep: false },
      collider: { shape: { kind: "box", size: { x: 1, y: 1, z: 1 } } },
    });
  }
  for (const x of [-3, 3]) {
    world.spawn({
      transform: { position: { x, y: 0.5, z: 0 } },
      characterController: { movement: { mode: x < 0 ? "platformer" : "topDown" } },
    });
  }
  world.spawn({
    transform: { position: { x: 0, y: 2, z: -6 } },
    rigidBody: { kind: "kinematicPosition" },
    collider: { shape: { kind: "box", size: { x: 3, y: 0.4, z: 3 } } },
    platformPath: {
      points: [{ x: 0, y: 2, z: -6 }, { x: 4, y: 3, z: -6 }, { x: 0, y: 4, z: -6 }],
      mode: "loop",
      pauseSeconds: 0.25,
      spinDegPerS: { x: 0, y: 30, z: 0 },
    },
  });
  world.resource("physics").settle();
  return simulation;
}

Deno.test({
  name: "physics Systems allocate nothing per Tick on the fake backend",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = await allocScene();
    const world = simulation.world;
    const characters = world.query({ with: ["characterState"] }).entities;
    try {
      await assertNoAllocation({
        label: "step(1) with 200 bodies, 2 characters and a platform (fake backend)",
        warmUp: WARM_UP,
        iteration: () => simulation.step(1),
      });
      assert(characters.every((entity) => entity.characterState.lastGroundedTick > 0));
      assert(characters.some((entity) => entity.characterState.jumpedTick > 0));
    } finally {
      simulation.dispose();
    }
  },
});

Deno.test({
  name: "valid raycast, shapeCast and overlap arguments are checked without allocating",
  ignore: !canMeasureAllocation,
  async fn() {
    // Not loaded: the backend is null, so only the argument checks and the early return run.
    const simulation = await physicsTestSimulation({ load: false });
    const physics = simulation.world.resource("physics");
    const sphere = { kind: "sphere", radius: 0.3 } as const;
    const box = { kind: "box", size: { x: 1, y: 2, z: 1 } } as const;
    const origin = { x: 1.5, y: 2.25, z: -3 };
    const direction = { x: 0, y: -1, z: 0 };
    const out: EntityId[] = [];
    try {
      await assertNoAllocation({
        label: "raycast + shapeCast + overlap argument checks",
        warmUp: 20_000,
        iteration: () => {
          physics.raycast(origin, direction, 10);
          physics.shapeCast(sphere, origin, direction, 10);
          physics.overlap(box, origin, out);
        },
      });
    } finally {
      simulation.dispose();
    }
  },
});
