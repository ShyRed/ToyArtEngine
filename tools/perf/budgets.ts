/**
 * The performance budget file `tools/perf/budgets.json` (PERF-01–04, PERF-11; M18 §4.1, ADR 0117):
 * the PERF limits (edited by hand) and the accepted bundle and benchmark baselines (written by
 * `perf:accept` and `bench:accept` only). Every perf tool reads it through {@link readBudgets},
 * which throws TAE9722 listing every invalid field. M21 (§18.2) adds the pipeline and grass blade
 * limits per Quality (equal to `QualitySettings.pipelineBudget` and `grassBlades`), the
 * generation load limits and the compile hitch limit. M23 (§7.1, §9.1) adds the Long Frame
 * threshold and the reference-calibrated absolute limits of TypeScript benches.
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import type { QualityLevel } from "@toyart/render";
import { toolchainErrors } from "../toolchain/toolchain_errors.ts";

/** The budget file's path in the repository. */
export const BUDGETS_PATH = new URL("./budgets.json", import.meta.url);

/** One app's gzip bytes per bundle group (M18 §15.3). */
export type BundleSizes = Readonly<Record<"eager" | "core" | "total", number>>;

/** The PERF limits; hand-edited. */
export interface PerfLimits {
  readonly frame: {
    readonly desktopHigh: {
      readonly fps: number;
      readonly simulationMs: number;
      readonly renderCpuMs: number;
      readonly drawCalls: number;
      readonly triangles: number;
    };
    readonly mobileLow: {
      readonly fps: number;
      readonly drawCalls: number;
      readonly triangles: number;
    };
    readonly remotePlayers: { readonly desktopHigh: number; readonly mobileLow: number };
    /** A worked Frame longer than this is a Long Frame, ms (= `LONG_FRAME_MS`, M23 §7.1). */
    readonly longFrameMs: number;
  };
  readonly memory: {
    readonly desktopHeapMb: number;
    readonly mobileHeapMb: number;
    readonly desktopTextureMb: number;
    readonly mobileTextureMb: number;
  };
  readonly load: {
    readonly coreGzipBytes: number;
    readonly firstPlayableMs: number;
    readonly throttleMbit: number;
    /**
     * The least extra ms `load_budget.e2e.ts` allows on a software GPU (SwiftShader, CI), which
     * compiles the demo's shaders on the CPU (1.8–2.2 s on a CI runner, M18 §17 note); since M21
     * the allowance is the measured Pipeline Warm-up when that is longer (M21 §18.3 note). Real
     * GPUs are judged against `firstPlayableMs` alone.
     */
    readonly softwareGpuAllowanceMs: number;
    /**
     * Cold first playable Frame of a Look Target Level at `low` with `?nocache=1` on a software
     * GPU (SwiftShader, CI), ms; `look_load.e2e.ts` checks it (M21 §18.3). PERF-03 itself
     * (`firstPlayableMs`) is judged on the real-GPU reference run recorded on the milestone page:
     * SwiftShader generates, compiles and renders on the CPU. PROVISIONAL until CI numbers are
     * accepted: the slowest local SwiftShader measurement (lookGlade, 4.4 s; the others 3.6-3.9 s)
     * × 1.5, rounded up to 7 s.
     */
    readonly lookSoftwareGpuFirstPlayableMs: number;
  };
  readonly server: {
    readonly tickMs: number;
    readonly tickBudgetMs: number;
    readonly downstreamKBps: number;
    readonly criticalChunkMs: number;
    readonly players: number;
  };
  readonly soak: { readonly heapGrowthRatio: number; readonly heapGrowthSlackMb: number };
  /** Render pipelines after the Level warm-up per Quality (= `QualitySettings.pipelineBudget`). */
  readonly pipelines: Readonly<Record<QualityLevel, number>>;
  /** Grass blades drawn per Quality (= `QualitySettings.grassBlades`). */
  readonly grassBlades: Readonly<Record<QualityLevel, number>>;
  readonly generation: {
    /**
     * A warm (cached) load's generation work at most this share of the cold one (PERF-14): the
     * load report's `totalMs` without `warmUpMs`, plus the deferred Texture Bakes.
     */
    readonly warmCacheRatio: number;
    /** Gzip bytes a Level's generation inputs may add (Recipes, specs). */
    readonly levelGzipBytes: number;
  };
  /**
   * Vendored font bytes (M22 §4.6, WOFF2: bytes, not gzip): the start preload, every Player Latin
   * file and every Studio Latin file; set to the vendored sizes + 10 %.
   */
  readonly fonts: {
    readonly preloadBytes: number;
    readonly playerLatinBytes: number;
    readonly studioLatinBytes: number;
  };
  /**
   * The showcase download budget (PERF-13, M22 §18): gzip bytes of the First Playable Set (every
   * same-origin resource fetched before the first playable Frame, plus the document) of the demo
   * and of every template's Game (`download_budget.ts`).
   */
  readonly download: { readonly firstPlayableGzipBytes: number };
  /** Longest Frame allowed in the first 10 s after the warm-up (shader compile hitches), ms. */
  readonly compileHitchMs: number;
  /** Absolute limits of TypeScript benches on the reference machine (M23 §9.1). */
  readonly benchmarks: {
    /**
     * The TS calibration bench's mean on the reference machine, ms; `bench:check` converts a
     * bench mean to reference ms as `mean × referenceCalibrationMs / runCalibrationMean`. 0 turns
     * the absolute limits off (`bench:check` warns with TAE9719).
     */
    readonly referenceCalibrationMs: number;
    /** Reference ms per bench id (`<path>#<bench name>`, as `bench_results.ts` names them). */
    readonly absoluteMs: Readonly<Record<string, number>>;
  };
}

/** The budget file. */
export interface PerfBudgets {
  readonly type: "perfBudgets";
  readonly formatVersion: 1;
  /** Regression tolerance for bundles and benchmarks: 0.10. */
  readonly regression: number;
  readonly limits: PerfLimits;
  /** Gzip bytes per app and group (`eager`, `core`, `total`), from the last accepted build. */
  readonly bundles: Readonly<Record<string, BundleSizes>>;
  /** Benchmark baselines: calibrated ratio (bench mean / calibration mean) per bench id. */
  readonly benchmarks: Readonly<Record<string, number>>;
}

/** The bench id of `computeMeshDetail`'s 6,000-vertex case, held to 4 reference ms (M23 §9.1). */
export const MESH_DETAIL_BENCH_ID =
  "packages/procgen/src/mesh/mesh_detail_bench.ts#computeMeshDetail, 6 000 vertices in two parts (budget 4 ms)";

/** The limits of the M18 contract (§4.1) and M21 (§18.2); the shape `readBudgets` checks against. */
export const DEFAULT_PERF_LIMITS: PerfLimits = {
  frame: {
    desktopHigh: {
      fps: 60,
      simulationMs: 4,
      renderCpuMs: 6,
      drawCalls: 300,
      triangles: 1_500_000,
    },
    mobileLow: { fps: 30, drawCalls: 120, triangles: 300_000 },
    remotePlayers: { desktopHigh: 63, mobileLow: 15 },
    longFrameMs: 50,
  },
  memory: { desktopHeapMb: 512, mobileHeapMb: 512, desktopTextureMb: 1024, mobileTextureMb: 256 },
  load: {
    coreGzipBytes: 1_572_864,
    firstPlayableMs: 5000,
    throttleMbit: 20,
    softwareGpuAllowanceMs: 1500,
    lookSoftwareGpuFirstPlayableMs: 9000,
  },
  server: { tickMs: 10, tickBudgetMs: 50, downstreamKBps: 16, criticalChunkMs: 20, players: 64 },
  soak: { heapGrowthRatio: 0.1, heapGrowthSlackMb: 16 },
  pipelines: { low: 64, medium: 96, high: 128, ultra: 160 },
  grassBlades: { low: 20_000, medium: 60_000, high: 150_000, ultra: 300_000 },
  generation: { warmCacheRatio: 0.5, levelGzipBytes: 153_600 },
  compileHitchMs: 50,
  download: { firstPlayableGzipBytes: 3_145_728 },
  fonts: { preloadBytes: 43_041, playerLatinBytes: 80_437, studioLatinBytes: 97_526 },
  benchmarks: {
    referenceCalibrationMs: 6.7, // VERIFIED on the development machine, 2026-12-11 (M23 §9.1)
    absoluteMs: { [MESH_DETAIL_BENCH_ID]: 4 },
  },
};

/** Paths of `limits` whose value is a record of any keys to non-negative numbers. */
const RECORD_PATHS: ReadonlySet<string> = new Set(["limits.benchmarks.absoluteMs"]);

const BUNDLE_GROUPS = ["eager", "core", "total"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** Problems of `value` against the shape of `template` (every leaf a non-negative number). */
function checkShape(value: unknown, template: object, path: string, problems: string[]): void {
  if (!isRecord(value)) {
    problems.push(`${path}: must be an object`);
    return;
  }
  if (RECORD_PATHS.has(path)) {
    for (const [key, amount] of Object.entries(value)) {
      if (!isAmount(amount)) problems.push(`${path}.${key}: must be a non-negative number`);
    }
    return;
  }
  for (const [key, expected] of Object.entries(template)) {
    const at = `${path}.${key}`;
    if (!Object.hasOwn(value, key)) problems.push(`${at}: missing`);
    else if (typeof expected === "object") checkShape(value[key], expected, at, problems);
    else if (!isAmount(value[key])) problems.push(`${at}: must be a non-negative number`);
  }
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(template, key)) problems.push(`${path}.${key}: unknown field`);
  }
}

/** Every problem of a parsed budget file; empty when it is valid. */
export function budgetProblems(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) return ["the file must hold a JSON object"];
  if (value.type !== "perfBudgets") problems.push(`type: must be "perfBudgets"`);
  if (value.formatVersion !== 1) problems.push("formatVersion: must be 1");
  const regression = value.regression;
  if (!(isAmount(regression) && regression <= 1)) {
    problems.push("regression: must be a number in 0..1");
  }
  checkShape(value.limits, DEFAULT_PERF_LIMITS, "limits", problems);
  if (!isRecord(value.bundles)) problems.push("bundles: must be an object");
  else {
    for (const [app, sizes] of Object.entries(value.bundles)) {
      const template = Object.fromEntries(BUNDLE_GROUPS.map((group) => [group, 0]));
      checkShape(sizes, template, `bundles.${app}`, problems);
    }
  }
  if (!isRecord(value.benchmarks)) problems.push("benchmarks: must be an object");
  else {
    for (const [id, ratio] of Object.entries(value.benchmarks)) {
      if (!isAmount(ratio)) problems.push(`benchmarks.${id}: must be a non-negative number`);
    }
  }
  return problems;
}

/** Reads and checks the budget file; TAE9722 when it is unreadable, not JSON or invalid. */
export async function readBudgets(path: string | URL = BUDGETS_PATH): Promise<PerfBudgets> {
  const shown = path instanceof URL ? path.pathname : path;
  let parsed: unknown;
  try {
    parsed = JSON.parse(await Deno.readTextFile(path));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw toolchainErrors.invalidBudgetFile({ path: shown, problems: [reason] });
  }
  const problems = budgetProblems(parsed);
  if (problems.length > 0) throw toolchainErrors.invalidBudgetFile({ path: shown, problems });
  return parsed as PerfBudgets;
}

/** The canonical JSON text of a budget file (`formatDocument`), as `perf:accept` writes it. */
export function formatBudgets(budgets: PerfBudgets): string {
  return formatDocument(budgets);
}
