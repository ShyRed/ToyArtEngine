/**
 * The pass rule of `deno task probe:streaming` (M13 contract §17, exit criterion 2): during a
 * 5-minute flight at 50 m/s the per-Frame Chunk activation never exceeds 2 ms and the cosmetic
 * generation of a Chunk never exceeds 8 ms on the reference machine. Also the looser gate of the
 * CI e2e `streaming.e2e.ts` (headless SwiftShader, 60 s flight, §19.1). Pure, so both are tested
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

/**
 * CI: the activation p95 per Frame, ms (`streaming.e2e.ts`): four times the 2 ms budget, a guard
 * against gross regressions only. Under headless SwiftShader nearly every Frame spends its whole budget
 * and the CPU is shared with the rasterizer and the generation workers, so that unit runs slow:
 * p95 ≈ 2.1 ms on a 16-core machine at 14 Frames per second, 3.4-4.2 ms on a 4-vCPU CI runner at 7, and
 * ≈ 0.3 ms with a real GPU (M13 §19.7). `overBudgetFrames == 0` checks the budget itself.
 */
export const CI_ACTIVATION_P95_MS = 8;
/**
 * CI: the p95 generation job of a Chunk, ms. A guard against gross regressions, not the 8 ms
 * target: headless SwiftShader rasterizes on the CPU and competes with the generation workers. A
 * 60 s flight that keeps up measured p95 ≈ 25 ms there and ≈ 10 ms with a real GPU (M13 §19.7).
 */
export const CI_GENERATION_P95_MS = 64;
/** CI: the slowest generation job after warm-up, ms (≈ 100 ms measured under SwiftShader). */
export const CI_GENERATION_WARM_MAX_MS = 256;

/** The part of `game.openWorld.stats()` the CI gate reads. */
export interface StreamingCiStats {
  readonly activation: { readonly p95Ms: number; readonly overBudgetFrames: number };
  readonly generation: {
    readonly jobs: number;
    readonly p95Ms: number;
    readonly warmMaxMs: number;
  };
}

/**
 * The failures of the CI flight in `streaming.e2e.ts`: `activation.p95Ms` above
 * {@link CI_ACTIVATION_P95_MS}, Frames that started a unit over budget, a flight that generated no
 * Chunk, `generation.p95Ms` above {@link CI_GENERATION_P95_MS} or `generation.warmMaxMs` above
 * {@link CI_GENERATION_WARM_MAX_MS}. `generation.maxMs` is only reported on CI (it includes the
 * first jobs' warm-up). Empty when it passed.
 */
export function streamingCiFailures(stats: StreamingCiStats): string[] {
  const failures: string[] = [];
  if (!(stats.activation.p95Ms <= CI_ACTIVATION_P95_MS)) {
    failures.push(`activation.p95Ms ${stats.activation.p95Ms} > ${CI_ACTIVATION_P95_MS} ms`);
  }
  if (stats.activation.overBudgetFrames !== 0) {
    failures.push(`${stats.activation.overBudgetFrames} Frame(s) started a unit over budget`);
  }
  const generation = stats.generation;
  if (generation.jobs === 0) {
    failures.push("no Chunk was generated during the flight");
    return failures;
  }
  // `!(x <= limit)` so a missing or NaN timing fails instead of passing vacuously.
  if (!(generation.p95Ms <= CI_GENERATION_P95_MS)) {
    failures.push(`generation.p95Ms ${generation.p95Ms} > ${CI_GENERATION_P95_MS} ms`);
  }
  if (!(generation.warmMaxMs <= CI_GENERATION_WARM_MAX_MS)) {
    failures.push(`generation.warmMaxMs ${generation.warmMaxMs} > ${CI_GENERATION_WARM_MAX_MS} ms`);
  }
  return failures;
}
