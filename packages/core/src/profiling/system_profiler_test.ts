/**
 * The Simulation profiler seam (DEV-10; M18 contract §5.1) before the measuring rings exist: off by
 * default, `SimulationOptions.profile` enables it (with marks for "marks"), invalid options are
 * TAE1112, and the report has zero Frames.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "../loop/simulation.ts";
import { PROFILE_WINDOW_FRAMES } from "./profile_report.ts";
import type { InertSimulationProfiler } from "./system_profiler.ts";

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
  assertEquals([marked.enabled, (marked as InertSimulationProfiler).marks], [true, true]);
});

Deno.test("invalid profile and now options are TAE1112", () => {
  for (const options of [{ profile: "yes" }, { now: 5 }]) {
    const error = assertThrows(() => createSimulation(options as never));
    assertEquals(isToyArtError(error, "TAE1112"), true, JSON.stringify(options));
  }
});

Deno.test("before the rings exist, a report has zero Frames and no GPU time", () => {
  const simulation = createSimulation({ profile: true });
  simulation.profiler.recordGpuMs(4);
  simulation.advance(1 / 60);
  assertEquals(simulation.profiler.report(), {
    frames: 0,
    frameMs: { mean: 0, p95: 0, max: 0 },
    simulationMs: { mean: 0, p95: 0, max: 0 },
    renderCpuMs: { mean: 0, p95: 0, max: 0 },
    gpuMs: null,
    systems: [],
  });
});
