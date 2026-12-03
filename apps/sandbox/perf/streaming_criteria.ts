/**
 * The pass rule of `deno task probe:streaming` (M13 contract §17, exit criterion 2): during a
 * 5-minute flight at 50 m/s the per-Frame Chunk activation never exceeds 2 ms and the cosmetic
 * generation of a Chunk never exceeds 8 ms on the reference machine. Pure, so it is tested
 * without a browser.
 *
 * @module
 */

/** The activation budget per Frame, ms (PERF-10, `STREAMING_FRAME_BUDGET_MS`). */
export const ACTIVATION_MAX_MS = 2;
/** The cosmetic generation of one Chunk, ms (exit criterion 2). */
export const GENERATION_MAX_MS = 8;
/** Flight speed, m/s. */
export const PROBE_SPEED_M_PER_S = 50;
/** Flight time, ms (5 minutes). */
export const PROBE_FLIGHT_MS = 5 * 60_000;

/** The part of `game.openWorld.stats()` the rule reads. */
export interface StreamingProbeStats {
  readonly activation: {
    readonly maxMs: number;
    readonly p95Ms: number;
    readonly overBudgetFrames: number;
  };
  readonly generation: { readonly jobs: number; readonly maxMs: number };
}

/**
 * The failures of a probe run: `activation.maxMs` above {@link ACTIVATION_MAX_MS},
 * `generation.maxMs` above {@link GENERATION_MAX_MS}, Frames that started a unit over budget, or a
 * run that generated no Chunk at all. Empty when it passed.
 */
export function streamingProbeFailures(stats: StreamingProbeStats): string[] {
  const failures: string[] = [];
  if (stats.activation.maxMs > ACTIVATION_MAX_MS) {
    failures.push(`activation.maxMs ${stats.activation.maxMs} > ${ACTIVATION_MAX_MS} ms`);
  }
  if (stats.generation.maxMs > GENERATION_MAX_MS) {
    failures.push(`generation.maxMs ${stats.generation.maxMs} > ${GENERATION_MAX_MS} ms`);
  }
  if (stats.activation.overBudgetFrames !== 0) {
    failures.push(`${stats.activation.overBudgetFrames} Frame(s) started a unit over budget`);
  }
  if (stats.generation.jobs === 0) failures.push("no Chunk was generated during the flight");
  return failures;
}
