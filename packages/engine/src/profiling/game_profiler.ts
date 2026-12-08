/**
 * `game.profiler` (DEV-10; M18 contract §5.2): the Game's view of the Simulation profiler.
 * `enable()` resolves once the report code is loaded (the lazy part arrives with the profiling
 * stream; today it resolves at once).
 *
 * @module
 */

import type { ProfileReport, SimulationProfiler } from "@toyart/core";

/** `game.profiler`. */
export interface GameProfiler {
  readonly enabled: boolean;
  /** Loads the report code, then enables profiling (`marks`: User Timing marks too). */
  enable(options?: { readonly marks?: boolean }): Promise<void>;
  disable(): void;
  report(): ProfileReport;
}

/** Creates `game.profiler` over a Simulation's profiler. */
export function createGameProfiler(profiler: SimulationProfiler): GameProfiler {
  return {
    get enabled() {
      return profiler.enabled;
    },
    enable(options) {
      profiler.enable(options);
      return Promise.resolve();
    },
    disable: () => profiler.disable(),
    report: () => profiler.report(),
  };
}
