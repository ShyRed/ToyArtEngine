/**
 * Frame-time statistics and the pass rule of `deno task probe:fps` (M03 contract §16.1, exit
 * criterion 5). Pure; `fps_probe.ts` measures, this file judges.
 *
 * @module
 */

/** Pass thresholds of exit criterion 5. */
export const FPS_CRITERION = { minMeanFps: 58, maxP95Ms: 18.5 } as const;

/** What the probe records. */
export interface FpsRecord {
  readonly gpu: string;
  readonly browser: string;
  readonly backend: string;
  readonly meanFps: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly drawCalls: number;
  readonly programs: number;
}

/** Percentile `p` (0..1) of `sorted` (ascending), nearest rank. */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

/** Mean fps and Frame-time percentiles of `frameTimes` (ms). */
export function frameStats(frameTimes: readonly number[]) {
  const sorted = [...frameTimes].sort((a, b) => a - b);
  const meanMs = frameTimes.reduce((sum, value) => sum + value, 0) / frameTimes.length;
  return {
    meanFps: 1000 / meanMs,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    p99Ms: percentile(sorted, 0.99),
  };
}

/** True when the record meets exit criterion 5. */
export function meetsCriterion(record: Pick<FpsRecord, "meanFps" | "p95Ms">): boolean {
  return record.meanFps >= FPS_CRITERION.minMeanFps && record.p95Ms <= FPS_CRITERION.maxP95Ms;
}
