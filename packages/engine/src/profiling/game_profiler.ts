/**
 * `game.profiler` (DEV-10; M18 contract §5.2): the Game's view of the Simulation profiler.
 * `enable()` resolves once the report code is loaded (the lazy part arrives with the profiling
 * stream; today it resolves at once). Since M24 (§4.3) the report carries the renderer's Render
 * Pass Report of the last worked Frame (`renderPasses`, null headless). Since M23 (§7.2)
 * `longFrames()` returns the last Long Frames the profiler recorded.
 *
 * @module
 */

import type { LongFrame, ProfileReport, SimulationProfiler } from "@toyart/core";
import type { RenderPassReport, RenderStats } from "@toyart/render";
import { copyRenderPassReport } from "./render_pass_entries.ts";

/** What `game.profiler.report()` returns (M24 §4.3). */
export type GameProfileReport = ProfileReport & {
  /** The last worked Frame's draws per render pass and shadow map; null in headless Games. */
  readonly renderPasses: RenderPassReport | null;
};

/** `game.profiler`. */
export interface GameProfiler {
  readonly enabled: boolean;
  /** Loads the report code, then enables profiling (`marks`: User Timing marks too). */
  enable(options?: { readonly marks?: boolean }): Promise<void>;
  disable(): void;
  /** The profiler's window, plus the Render Pass Report since M24 (a copy; allocates). */
  report(): GameProfileReport;
  /**
   * The last `LONG_FRAME_RING` (64) Long Frames since profiling was enabled, oldest first (copies;
   * M23 §7.2): worked Frames over `LONG_FRAME_MS` from their start to the next Frame's start, with
   * their slowest System, simulation and render CPU ms, the Work Queues that completed work and
   * the cause. Recorded only while the profiler is enabled; empty before.
   */
  longFrames(): readonly LongFrame[];
}

/**
 * Creates `game.profiler` over a Simulation's profiler and, in a browser Game, the renderer whose
 * `stats.passes` the report copies.
 */
export function createGameProfiler(
  profiler: SimulationProfiler,
  renderer?: { readonly stats: Pick<RenderStats, "passes"> },
): GameProfiler {
  return {
    get enabled() {
      return profiler.enabled;
    },
    enable(options) {
      profiler.enable(options);
      return Promise.resolve();
    },
    disable: () => profiler.disable(),
    report: () => ({
      ...profiler.report(),
      renderPasses: renderer === undefined ? null : copyRenderPassReport(renderer.stats.passes),
    }),
    longFrames: () => profiler.longFrames(),
  };
}
