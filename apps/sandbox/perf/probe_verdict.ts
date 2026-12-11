/**
 * The M18 columns and pass rules of `deno task probe:fps` (M18 contract §4.4), pure:
 *
 * - desktop runs: the M03 frame rule (mean ≥ 58 fps, p95 ≤ 18.5 ms) **and** the simulation and
 *   render CPU means within `limits.frame.desktopHigh` of the budget file (4 ms, 6 ms);
 * - `--mobile` runs: mean ≥ 29 fps and p95 ≤ 36 ms (the 30 fps cap);
 * - `--ultra` runs (M21 §18.3): recorded only, no pass mark ({@link recordFailures});
 * - since M23 (§7.4) every other run also fails on a Long Frame after warm-up (TAE9734, built by
 *   `long_frames.ts`).
 *
 * The columns come from `__toyart.perf()`: simulation, render CPU and GPU ms (mean, p95), draw
 * calls, triangles, the final dynamic resolution scale and the Quality level.
 *
 * @module
 */

import { meetsCriterion } from "./frame_stats.ts";

/** Pass thresholds of `--mobile` (§4.4). */
export const MOBILE_FPS_CRITERION = { minMeanFps: 29, maxP95Ms: 36 } as const;

/** Mean and p95 of one profiled quantity, ms. */
export interface MeanP95 {
  readonly mean: number;
  readonly p95: number;
}

/** The M18 columns of one probe record. */
export interface ProbePerfColumns {
  readonly simulationMs: MeanP95;
  readonly renderCpuMs: MeanP95;
  /** Null without GPU timing (WebGL2, no `timestamp-query`). */
  readonly gpuMs: MeanP95 | null;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly dynamicScale: number;
  readonly quality: string;
}

/** The part of `__toyart.perf()` the columns read. */
export interface PerfSnapshotLike {
  readonly report: {
    readonly simulationMs: MeanP95;
    readonly renderCpuMs: MeanP95;
    readonly gpuMs: MeanP95 | null;
  };
  readonly stats: { readonly drawCalls: number; readonly triangles: number };
  readonly dynamicScale: number;
  readonly quality: string;
}

/** The columns of a snapshot (only the numbers the probe prints). */
export function perfColumns(snapshot: PerfSnapshotLike): ProbePerfColumns {
  const pick = (stat: MeanP95) => ({ mean: stat.mean, p95: stat.p95 });
  return {
    simulationMs: pick(snapshot.report.simulationMs),
    renderCpuMs: pick(snapshot.report.renderCpuMs),
    gpuMs: snapshot.report.gpuMs === null ? null : pick(snapshot.report.gpuMs),
    drawCalls: snapshot.stats.drawCalls,
    triangles: snapshot.stats.triangles,
    dynamicScale: snapshot.dynamicScale,
    quality: snapshot.quality,
  };
}

/** The desktop simulation and render CPU limits (`limits.frame.desktopHigh`). */
export interface DesktopCpuLimits {
  readonly simulationMs: number;
  readonly renderCpuMs: number;
}

/** Every reason a probe record fails; empty when it passes. */
export function probeFailures(
  record: { readonly meanFps: number; readonly p95Ms: number } & ProbePerfColumns,
  mobile: boolean,
  limits: DesktopCpuLimits,
): string[] {
  const failures: string[] = [];
  if (mobile) {
    if (
      record.meanFps < MOBILE_FPS_CRITERION.minMeanFps ||
      record.p95Ms > MOBILE_FPS_CRITERION.maxP95Ms
    ) {
      failures.push(
        `mobile needs mean >= ${MOBILE_FPS_CRITERION.minMeanFps} fps and p95 <= ` +
          `${MOBILE_FPS_CRITERION.maxP95Ms} ms (got ${record.meanFps.toFixed(1)} fps, ` +
          `${record.p95Ms.toFixed(2)} ms)`,
      );
    }
    return failures;
  }
  if (!meetsCriterion(record)) {
    failures.push(
      `desktop needs mean >= 58 fps and p95 <= 18.5 ms (got ${record.meanFps.toFixed(1)} fps, ` +
        `${record.p95Ms.toFixed(2)} ms)`,
    );
  }
  if (record.simulationMs.mean > limits.simulationMs) {
    failures.push(
      `simulation ${record.simulationMs.mean.toFixed(2)} ms > ${limits.simulationMs} ms`,
    );
  }
  if (record.renderCpuMs.mean > limits.renderCpuMs) {
    failures.push(`render CPU ${record.renderCpuMs.mean.toFixed(2)} ms > ${limits.renderCpuMs} ms`);
  }
  return failures;
}

/**
 * The failures of a record in its run mode: `--ultra` records the frame time with no pass mark
 * (always empty); otherwise {@link probeFailures} plus the TAE9734 Long Frame failure when there
 * is one (M23 §7.4).
 */
export function recordFailures(
  record: { readonly meanFps: number; readonly p95Ms: number } & ProbePerfColumns,
  mode: { readonly mobile: boolean; readonly ultra: boolean },
  limits: DesktopCpuLimits,
  longFrameFailure: string | null = null,
): string[] {
  if (mode.ultra) return [];
  const failures = probeFailures(record, mode.mobile, limits);
  if (longFrameFailure !== null) failures.push(longFrameFailure);
  return failures;
}
