/**
 * PERF-05 leak gate with real Rapier (M02 contract §15.4 item 2, in `deno task test:alloc`): the
 * alloc gate's scene (200 dynamic bodies, 2 scripted characters, 1 platform with a path and spin) on
 * Rapier retains less than 256 KiB after gc() over 1,000 `step(1)`. Rapier's JS glue allocates per
 * call (≈ 113–142 KiB per world.step with 200 bodies, VERIFIED): that garbage is collected, only
 * retained growth fails the gate. A second gate runs spawn, step and despawn-all cycles, with and
 * without `physics.reset()` (where removals of Rapier bodies, characters, KCCs, queues and Worlds
 * are most likely to be missed), and compares `heapUsed` (the JS wrappers a missed removal keeps
 * alive; a despawn that skips `removeRigidBody` fails it) and `memoryUsage().external`
 * (ArrayBuffer backing stores) after several awaited gc() rounds. Runs only with
 * `--v8-flags=--expose-gc`.
 *
 * @module
 */

import { assert } from "@std/assert";
import { definePlugin, defineSystem, type Entity, type Simulation, type World } from "@toyart/core";
import { canMeasureAllocation } from "@toyart/core/testing";
import { physicsTestFloor, physicsTestRapierSimulation } from "./testing/physics_test_plugin.ts";

const RETAINED_LIMIT_BYTES = 256 * 1024;
const WARM_UP = 300;
const MEASURED = 1_000;

const gc = (globalThis as { gc?: () => void }).gc;

/** Characters run back and forth and jump on a fixed Tick pattern. */
const script = definePlugin({
  name: "leakScript",
  systems: {
    intent: defineSystem({
      queries: { characters: { with: ["characterIntent"] } },
      run(_world, ctx) {
        const tick = ctx.time.tick;
        for (const entity of ctx.queries.characters) {
          const intent = entity.characterIntent;
          intent.move.x = Math.floor(tick / 120) % 2 === 0 ? 1 : -1;
          if (tick % 90 === 0) intent.jumpPressedTick = tick;
          intent.jump = tick % 90 < 10;
        }
      },
    }),
  },
});

async function leakScene(): Promise<Simulation> {
  const simulation = await physicsTestRapierSimulation({ plugins: [script] });
  const world = simulation.world;
  physicsTestFloor(world, 0, 80);
  for (let i = 0; i < 200; i++) {
    world.spawn({
      transform: { position: { x: (i % 20) * 1.5 - 15, y: 5 + Math.floor(i / 20) * 1.5, z: 6 } },
      rigidBody: { kind: "dynamic", canSleep: false },
      collider: { shape: { kind: "box" }, layer: "prop" },
    });
  }
  for (const x of [-3, 3]) {
    world.spawn({
      transform: { position: { x, y: 0.5, z: 0 } },
      characterController: { movement: { mode: x < 0 ? "platformer" : "topDown" } },
    });
  }
  world.spawn({
    transform: { position: { x: 0, y: 1, z: -6 } },
    rigidBody: { kind: "kinematicPosition" },
    collider: { shape: { kind: "box", size: { x: 3, y: 0.3, z: 3 } } },
    platformPath: {
      points: [{ x: 0, y: 1, z: -6 }, { x: 6, y: 1, z: -6 }],
      spinDegPerS: { x: 0, y: 45, z: 0 },
    },
  });
  world.resource("physics").settle();
  return simulation;
}

function settledHeap(): number {
  gc!();
  gc!();
  return Deno.memoryUsage().heapUsed;
}

Deno.test({
  name: "real Rapier retains less than 256 KiB over 1,000 Ticks of the gate scene",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = await leakScene();
    try {
      for (let i = 0; i < WARM_UP; i++) simulation.step(1);
      const before = settledHeap();
      for (let i = 0; i < MEASURED; i++) simulation.step(1);
      const retained = settledHeap() - before;
      assert(
        retained < RETAINED_LIMIT_BYTES,
        `retained ${(retained / 1024).toFixed(1)} KiB over ${MEASURED} Ticks (limit 256 KiB)`,
      );
    } finally {
      simulation.dispose();
    }
  },
});

/** Growth limit of the reset cycle gate (a leaked cycle of 300 bodies and 20 characters is far more). */
const CYCLE_LIMIT_BYTES = 2 * 1024 * 1024;
const CYCLE_WARM_UP = 10;
const CYCLES = 40;

/** gc() until ArrayBuffer sweeping settled (it finishes in later tasks), then the memory figures. */
async function settledMemory(): Promise<{ external: number; heap: number }> {
  for (let i = 0; i < 6; i++) {
    gc!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const usage = Deno.memoryUsage();
  return { external: usage.external, heap: usage.heapUsed };
}

/**
 * One Level-load-like cycle: spawn 300 bodies and 20 characters, settle, step, despawn all, and
 * `physics.reset()` when `reset` (without it, bodies a despawn failed to remove would pile up).
 */
function cycle(simulation: Simulation, world: World, reset: boolean): void {
  const spawned: Entity[] = [physicsTestFloor(world, 0, 80)];
  for (let i = 0; i < 300; i++) {
    spawned.push(world.spawn({
      transform: { position: { x: (i % 20) * 1.5 - 15, y: 1 + Math.floor(i / 20) * 1.5, z: 4 } },
      rigidBody: { kind: "dynamic" },
      collider: { shape: { kind: "box" }, layer: "prop", contactEvents: i % 10 === 0 },
    }));
  }
  for (let i = 0; i < 20; i++) {
    spawned.push(world.spawn({
      transform: { position: { x: i * 2 - 20, y: 0.6, z: -4 } },
      characterController: {},
    }));
  }
  world.resource("physics").settle();
  simulation.step(5);
  for (const entity of spawned) world.despawn(entity);
  simulation.step(1); // delivers the synthesized exits
  if (reset) world.resource("physics").reset();
}

Deno.test({
  name:
    "spawn and despawn-all cycles, with and without physics.reset(), retain no WASM or heap memory",
  ignore: !canMeasureAllocation,
  async fn() {
    for (const reset of [false, true]) {
      const simulation = await physicsTestRapierSimulation();
      const world = simulation.world;
      try {
        for (let i = 0; i < CYCLE_WARM_UP; i++) cycle(simulation, world, reset);
        const before = await settledMemory();
        for (let i = 0; i < CYCLES; i++) cycle(simulation, world, reset);
        const after = await settledMemory();
        const external = after.external - before.external;
        const heap = after.heap - before.heap;
        const report = `reset ${reset}: external +${(external / 1024).toFixed(1)} KiB, heap +${
          (heap / 1024).toFixed(1)
        } KiB over ${CYCLES} cycles (limit ${CYCLE_LIMIT_BYTES / 1024} KiB each)`;
        assert(external < CYCLE_LIMIT_BYTES && heap < CYCLE_LIMIT_BYTES, report);
      } finally {
        simulation.dispose();
      }
    }
  },
});
