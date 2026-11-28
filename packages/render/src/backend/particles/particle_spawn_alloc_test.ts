/**
 * PERF-05 allocation gate for particle emission bookkeeping (`deno task test:alloc`, M03 §16.6, U11):
 * 1,000 Frames, each with one Tick, one burst particle and (every second Tick) one emitter particle,
 * through `ParticleSystem.update`: burst read, seeding, spawn records, Palette Vector colors, ring
 * writes, emitter stepping and attribute upload ranges, with the real three.js attribute objects and
 * no GPU. Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { qualitySettings } from "../../quality.ts";
import type { SyncFrame } from "../render_sync_types.ts";
import { ParticleSystem } from "./particle_system.ts";
import {
  recordingMaterials,
  renderableSimulation,
  scene,
  syncFrame,
  three,
} from "./renderable_test_kit.ts";

/** A burst payload the test reuses (the event bus keeps the reference until it is read). */
interface BurstPayload {
  readonly preset: "collectBurst" | "confetti" | "landingPuff" | "sparkle";
  readonly position: { x: number; y: number; z: number };
  readonly count: number;
  readonly seed: number;
  tick: number;
}

Deno.test({
  name: "1,000 Frames of particle spawns allocate nothing and the heap does not grow",
  ignore: !canMeasureAllocation,
  async fn() {
    // Validation off: the gate measures the particle path, not event payload validation.
    const sim = renderableSimulation([], "storybook", false);
    const particles = new ParticleSystem(
      three,
      sim.world,
      scene(),
      recordingMaterials(),
      qualitySettings("high"),
    );
    sim.world.spawn({
      transform: { position: { x: 0, y: 1, z: 0 } },
      particleEmitter: { preset: "smoke", rate: 30 },
    });
    sim.step(1);
    // The Frame advances one Tick per iteration, so old particles die and the rings never overflow.
    const frame = syncFrame(sim) as { -readonly [K in keyof SyncFrame]: SyncFrame[K] };
    particles.update(sim.world, frame);
    const bursts: BurstPayload[] = [
      { preset: "collectBurst", position: { x: 0, y: 1, z: 0 }, count: 1, seed: 0, tick: 0 },
      { preset: "confetti", position: { x: 1, y: 1, z: 0 }, count: 1, seed: 7, tick: 0 },
      { preset: "landingPuff", position: { x: 2, y: 0, z: 0 }, count: 1, seed: 0, tick: 0 },
      { preset: "sparkle", position: { x: 3, y: 1, z: 0 }, count: 1, seed: 0, tick: 0 },
    ];
    let next = 0;
    try {
      await assertNoAllocation({
        label: "ParticleSystem.update with one burst particle per Frame",
        // Long warm-up: the spawn path must reach its optimized tier (V8 boxes doubles before that).
        warmUp: 50_000,
        iteration: () => {
          const burst = bursts[next];
          burst.tick = frame.tick;
          sim.world.events.emit("particleBurst", burst);
          next = (next + 1) % bursts.length;
          frame.tick++;
          particles.update(sim.world, frame);
        },
      });
    } finally {
      particles.dispose();
      sim.dispose();
    }
  },
});
