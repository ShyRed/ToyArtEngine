/**
 * The Simulation profiler (DEV-10; M18 contract §5.1): per-System timings into preallocated rings,
 * off by default, zero allocation per Frame (I2).
 *
 * This module holds the interface and the profiler every Simulation has today: it records the
 * `enabled` switch and the `marks` choice but measures nothing yet, so `report()` returns a report
 * of zero Frames and `recordGpuMs` ignores its value. The measuring rings replace it in place
 * (stream C); the scheduler then pays one boolean branch per System while profiling is off.
 *
 * @module
 */

import { emptyProfileReport, type ProfileReport } from "./profile_report.ts";

/** `simulation.profiler`. */
export interface SimulationProfiler {
  readonly enabled: boolean;
  /** Starts measuring; `marks` also writes User Timing marks per Frame and phase. */
  enable(options?: { readonly marks?: boolean }): void;
  disable(): void;
  /** Builds a report from the rings (allocates; call at most a few times per second). */
  report(): ProfileReport;
  /** Render reports GPU ms per Frame here (no allocation). */
  recordGpuMs(ms: number): void;
}

/** Internal: the profiler of one Simulation (see the module doc). */
export class InertSimulationProfiler implements SimulationProfiler {
  enabled = false;
  /** True while enabled with `marks`. */
  marks = false;
  /** The clock profiling reads (SimulationOptions.now). */
  readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
  }

  enable(options?: { readonly marks?: boolean }): void {
    this.enabled = true;
    this.marks = options?.marks === true;
  }

  disable(): void {
    this.enabled = false;
    this.marks = false;
  }

  report(): ProfileReport {
    return emptyProfileReport();
  }

  recordGpuMs(_ms: number): void {}
}
