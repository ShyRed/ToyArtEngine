/**
 * The verdict of `deno task probe:load` per Level (M23 contract §8.1, PERF-03 and PERF-14), pure:
 *
 * - **cold**: `firstPlayableMs` of the cold open (`?nocache=1`, network throttled) at most
 *   `limits.load.firstPlayableMs`;
 * - **warm**: the warm open's generation work at most `limits.generation.warmCacheRatio` × the cold
 *   one. Generation work is measured as `look_load.e2e.ts` measures it: the load report's
 *   `totalMs` without the Pipeline Warm-up's `warmUpMs` (the Generation Cache stores no
 *   pipeline), plus the deferred bakes drained after the report (cache misses bake after the first
 *   playable Frame, M21 §11.2, M23 §8.2).
 *
 * Each breach is a TAE9735 (`toolchainErrors.loadProbeOverBudget`).
 *
 * @module
 */

import { type ToolchainError, toolchainErrors } from "../../../tools/toolchain/toolchain_errors.ts";

/** The load report fields the probe reads (`GenerationLoadReport`, M21 §18.1, M23 §8.3). */
export interface ProbedLoadReport {
  readonly level: string;
  readonly cache: "cold" | "warm" | "off";
  readonly meshesMs: number;
  readonly bakesMs: number;
  readonly figuresMs: number;
  readonly impostorsMs: number;
  readonly warmUpMs: number;
  readonly totalMs: number;
  readonly cacheHits: number;
  readonly cacheMisses: number;
  readonly firstPlayableMs: number;
  readonly compileMs?: number;
  readonly hiddenFramesMs?: number;
  readonly presentMs?: number;
}

/** One open of a Level as the probe measured it. */
export interface LoadRun {
  /** `__toyart.state().firstPlayableMs` after the open, ms. */
  readonly firstPlayableMs: number;
  readonly report: ProbedLoadReport;
  /** Wall time of draining `__toyart.generation.whenIdle()` after the report, ms. */
  readonly deferredMs: number;
}

/** The limits of the verdict, from `tools/perf/budgets.json`. */
export interface LoadLimits {
  /** `limits.load.firstPlayableMs`. */
  readonly firstPlayableMs: number;
  /** `limits.generation.warmCacheRatio`. */
  readonly warmCacheRatio: number;
}

/** A run's generation work: the report's total without the warm-up, plus the deferred bakes. */
export function generationWorkMs(run: LoadRun): number {
  return Math.max(0, run.report.totalMs - run.report.warmUpMs) + run.deferredMs;
}

/** Every breach of one Level's cold and warm runs (empty when it passes). */
export function loadVerdict(
  app: string,
  cold: LoadRun,
  warm: LoadRun,
  limits: LoadLimits,
): ToolchainError[] {
  const failures: ToolchainError[] = [];
  if (cold.firstPlayableMs > limits.firstPlayableMs) {
    failures.push(toolchainErrors.loadProbeOverBudget({
      app,
      measure: "cold first playable Frame",
      value: Math.round(cold.firstPlayableMs),
      limit: limits.firstPlayableMs,
      unit: " ms",
    }));
  }
  const coldMs = generationWorkMs(cold);
  const warmMs = generationWorkMs(warm);
  const limitMs = limits.warmCacheRatio * coldMs;
  if (warmMs > limitMs) {
    failures.push(toolchainErrors.loadProbeOverBudget({
      app,
      measure: `warm generation (${limits.warmCacheRatio} × cold ${Math.round(coldMs)} ms)`,
      value: Math.round(warmMs),
      limit: Math.round(limitMs),
      unit: " ms",
    }));
  }
  return failures;
}

/** One line of a run's load report for the log, with the M23 warm-up split when reported. */
export function describeLoadRun(label: string, run: LoadRun): string {
  const report = run.report;
  const split = report.compileMs === undefined ? "" : ` (compile ${report.compileMs}, hidden ` +
    `Frames ${report.hiddenFramesMs ?? 0}, present ${report.presentMs ?? 0})`;
  return `${label}: first playable ${Math.round(run.firstPlayableMs)} ms; total ` +
    `${report.totalMs} ms (meshes ${report.meshesMs}, bakes ${report.bakesMs}, figures ` +
    `${report.figuresMs}, Impostors ${report.impostorsMs}, warm-up ${report.warmUpMs}${split}); ` +
    `deferred ${Math.round(run.deferredMs)} ms; cache ${report.cache} ${report.cacheHits}/` +
    `${report.cacheHits + report.cacheMisses}`;
}
