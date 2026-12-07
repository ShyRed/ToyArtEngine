/**
 * The Simulation profiler (DEV-10; M18 contract §5.1): off by default, `SimulationOptions.profile`
 * enables it (with marks for "marks"), invalid options are TAE1112, the rings hold at most
 * PROFILE_WINDOW_FRAMES Frames, the report's stats and System timings follow an injected clock, and
 * profiling off records nothing.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "../loop/simulation.ts";
import { defineSystem } from "../schedule/system.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { PROFILE_WINDOW_FRAMES, statOf } from "./profile_report.ts";
import type { RingSimulationProfiler } from "./system_profiler.ts";

/** A clock that advances only when a System says so. */
function fakeClock() {
  const clock = { now: 0 };
  return { clock, now: () => clock.now };
}

/** A Simulation whose Systems advance the fake clock by fixed amounts (ms). */
function timedSimulation(profile: boolean | "marks" = true) {
  const { clock, now } = fakeClock();
  const plugin = definePlugin({
    name: "timed",
    systems: {
      step: defineSystem({ phase: "tick", run: () => void (clock.now += 2) }),
      draw: defineSystem({ phase: "render", run: () => void (clock.now += 3) }),
      sense: defineSystem({ phase: "input", run: () => void (clock.now += 0.5) }),
    },
  });
  return { simulation: createSimulation({ plugins: [plugin], profile, now }), clock };
}

Deno.test("the profiler is off by default and toggles with enable() and disable()", () => {
  const simulation = createSimulation();
  assertEquals(simulation.profiler.enabled, false);
  simulation.profiler.enable();
  assertEquals(simulation.profiler.enabled, true);
  simulation.profiler.disable();
  assertEquals(simulation.profiler.enabled, false);
  assertEquals(PROFILE_WINDOW_FRAMES, 120);
});

Deno.test("SimulationOptions.profile starts it enabled; 'marks' also asks for marks", () => {
  assertEquals(createSimulation({ profile: true }).profiler.enabled, true);
  const marked = createSimulation({ profile: "marks", now: () => 0 }).profiler;
  assertEquals([marked.enabled, (marked as RingSimulationProfiler).marks], [true, true]);
});

Deno.test("invalid profile and now options are TAE1112", () => {
  for (const options of [{ profile: "yes" }, { now: 5 }]) {
    const error = assertThrows(() => createSimulation(options as never));
    assertEquals(isToyArtError(error, "TAE1112"), true, JSON.stringify(options));
  }
});

Deno.test("a profiler that measured no Frame reports zero Frames and no GPU time", () => {
  const simulation = createSimulation({ profile: true });
  assertEquals(simulation.profiler.report(), {
    frames: 0,
    frameMs: { mean: 0, p95: 0, max: 0 },
    simulationMs: { mean: 0, p95: 0, max: 0 },
    renderCpuMs: { mean: 0, p95: 0, max: 0 },
    gpuMs: null,
    systems: [],
  });
});

Deno.test("the report sums Tick Systems per Frame and splits simulation from render CPU", () => {
  const { simulation } = timedSimulation();
  // 1/30 s per Frame at 60 Hz: two Ticks per Frame.
  for (let frame = 0; frame < 10; frame++) simulation.advance(1 / 30);
  const report = simulation.profiler.report();
  assertEquals(report.frames, 10);
  assertAlmostEquals(report.simulationMs.mean, 4, 1e-9); // 2 Ticks × 2 ms
  assertAlmostEquals(report.renderCpuMs.mean, 3.5, 1e-9); // input 0.5 + render 3
  assertAlmostEquals(report.frameMs.mean, 7.5, 1e-9);
  assertEquals(report.gpuMs, null);
  const step = report.systems.find((system) => system.name === "timed.step")!;
  assertEquals(step.phase, "tick");
  assertAlmostEquals(step.meanMs, 4, 1e-9);
  assertAlmostEquals(step.maxMs, 4, 1e-9);
  assertEquals(step.runsPerFrame, 2);
  assertEquals(report.systems[0].name, "timed.step", "slowest first");
  assertEquals(report.systems[1].name, "timed.draw");
  const draw = report.systems[1];
  assertEquals([draw.runsPerFrame, draw.meanMs], [1, 3]);
});

Deno.test("the window keeps the last PROFILE_WINDOW_FRAMES Frames; step() counts as a Frame", () => {
  const { simulation, clock } = timedSimulation();
  for (let frame = 0; frame < PROFILE_WINDOW_FRAMES + 30; frame++) simulation.step(1);
  assertEquals(simulation.profiler.report().frames, PROFILE_WINDOW_FRAMES);
  // One slow Frame shows in max and p95 is unaffected by a single outlier.
  const slow = createSimulation({
    plugins: [
      definePlugin({
        name: "slow",
        systems: {
          once: defineSystem({
            phase: "tick",
            run: (_world, ctx) => void (clock.now += ctx.time.tick === 5 ? 50 : 1),
          }),
        },
      }),
    ],
    profile: true,
    now: () => clock.now,
  });
  for (let frame = 0; frame < 100; frame++) slow.step(1);
  const report = slow.profiler.report();
  assertEquals(report.simulationMs.max, 50);
  assertEquals(report.simulationMs.p95, 1);
});

Deno.test("recordGpuMs fills gpuMs for the Frames it was reported in", () => {
  const { simulation } = timedSimulation();
  simulation.profiler.recordGpuMs(5);
  simulation.step(1);
  simulation.step(1); // no GPU sample for this Frame
  simulation.profiler.recordGpuMs(7);
  simulation.step(1);
  assertEquals(simulation.profiler.report().gpuMs, { mean: 6, p95: 7, max: 7 });
});

Deno.test("profiling off records nothing; enabling again starts a fresh window", () => {
  const { simulation, clock } = timedSimulation(false);
  for (let frame = 0; frame < 5; frame++) simulation.step(1);
  assertEquals(simulation.profiler.report().frames, 0);
  simulation.profiler.enable();
  simulation.step(1);
  simulation.profiler.disable();
  simulation.step(1);
  assertEquals(simulation.profiler.report().frames, 1);
  simulation.profiler.enable();
  assertEquals(simulation.profiler.report().frames, 0);
  assertEquals(clock.now > 0, true);
});

Deno.test("statOf: mean, nearest-rank p95 and max", () => {
  const values = Float64Array.from({ length: 20 }, (_, i) => i + 1);
  assertEquals(statOf(values, 20), { mean: 10.5, p95: 19, max: 20 });
  assertEquals(statOf(values, 0), { mean: 0, p95: 0, max: 0 });
});
