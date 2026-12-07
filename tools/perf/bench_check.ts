/**
 * `deno task bench:check [--artifact <file>] [--filter <substring>]` (QA-08, PERF-11; M18 §15.1,
 * ADR 0117):
 *
 * 1. runs `deno bench --json` over `packages/` and `apps/` plus `tools/perf/calibration_bench.ts`
 *    and, when `dotnet` is on the PATH and the bench project exists, `deno task bench:server`;
 * 2. computes each bench's Calibrated Ratio (its mean ÷ the calibration mean of the same run;
 *    server benches ÷ `server/calibration`);
 * 3. a bench whose ratio exceeds `baseline × (1 + regression)` is rerun alone with its calibration
 *    and fails (TAE9717) only when the rerun's ratio is over the limit too;
 * 4. absolute PERF-04 limits: `server/room.openWorld.tick64` ≤ `limits.server.tickMs` and
 *    `server/critical.chunk` ≤ `limits.server.criticalChunkMs` (confirmed by a rerun as well);
 * 5. `--artifact` gets `{ benchmarks: { id: ratio }, raw: { means, ... } }`, what `bench:accept`
 *    reads;
 * 6. a bench without a baseline is listed with TAE9719 (a warning) and passes.
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { type PerfBudgets, readBudgets } from "./budgets.ts";
import {
  type BenchMeans,
  calibratedRatios,
  calibrationOf,
  parseDenoBench,
  parseServerBench,
  TS_CALIBRATION_ID,
} from "./bench_results.ts";

/** The repository root (a file URL ending in `/`). */
export const REPO_ROOT = new URL("../../", import.meta.url);

/** The server bench project `bench:server` runs (stream S). */
export const SERVER_BENCH_PROJECT = "server/bench/ToyArtEngine.Server.Bench";

/** Server benches with an absolute PERF-04 limit, and which limit (`limits.server.*`, ms). */
export const ABSOLUTE_LIMITS = {
  "server/room.openWorld.tick64": "tickMs",
  "server/critical.chunk": "criticalChunkMs",
} as const satisfies Readonly<Record<string, keyof PerfBudgets["limits"]["server"]>>;

/** One measured run: means per bench id (calibrations included). */
export interface BenchRun {
  readonly means: BenchMeans;
}

/** What {@link judgeBenchmarks} decided. */
export interface BenchJudgement {
  /** Calibrated Ratios of the first run (written to the artifact). */
  readonly ratios: Map<string, number>;
  /** Confirmed regressions and absolute limit breaches (TAE9717). */
  readonly problems: string[];
  /** Benches without a baseline (TAE9719). */
  readonly missing: string[];
  /** Benches over the limit in the first run that the rerun cleared. */
  readonly cleared: string[];
}

/** Ratio formatted for reports. */
function ratioText(ratio: number): string {
  return ratio.toFixed(3);
}

/** The ids over their regression limit in a set of ratios. */
export function overRegression(
  ratios: ReadonlyMap<string, number>,
  baselines: Readonly<Record<string, number>>,
  regression: number,
): string[] {
  return [...ratios].filter(([id, ratio]) =>
    baselines[id] !== undefined && ratio > baselines[id] * (1 + regression)
  ).map(([id]) => id);
}

/** The absolute-limit breaches of a run: `[id, mean, limit]`. */
export function overAbsoluteLimit(
  means: BenchMeans,
  serverLimits: PerfBudgets["limits"]["server"],
): [string, number, number][] {
  const breaches: [string, number, number][] = [];
  for (const [id, key] of Object.entries(ABSOLUTE_LIMITS)) {
    const mean = means.get(id);
    if (mean !== undefined && mean > serverLimits[key]) {
      breaches.push([id, mean, serverLimits[key]]);
    }
  }
  return breaches;
}

/**
 * Steps 2 to 4 and 6: ratios, the confirmation rerun (`rerun(id)` measures that bench again with
 * its calibration) and the absolute limits.
 */
export async function judgeBenchmarks(
  run: BenchRun,
  budgets: PerfBudgets,
  rerun: (id: string) => Promise<BenchMeans>,
): Promise<BenchJudgement> {
  const ratios = calibratedRatios(run.means);
  const problems: string[] = [];
  const cleared: string[] = [];
  const missing = [...ratios.keys()].filter((id) => budgets.benchmarks[id] === undefined).sort();
  const suspects = new Set([
    ...overRegression(ratios, budgets.benchmarks, budgets.regression),
    ...overAbsoluteLimit(run.means, budgets.limits.server).map(([id]) => id),
  ]);
  for (const id of [...suspects].sort()) {
    const again = await rerun(id);
    const firstRatio = ratios.get(id);
    const baseline = budgets.benchmarks[id];
    let confirmed = false;
    if (firstRatio !== undefined && baseline !== undefined) {
      const limit = baseline * (1 + budgets.regression);
      const ratio = calibratedRatios(again).get(id);
      if (firstRatio > limit && (ratio === undefined || ratio > limit)) {
        confirmed = true;
        problems.push(
          `${id}: Calibrated Ratio ${ratioText(firstRatio)} and ${
            ratio === undefined ? "no rerun result" : `${ratioText(ratio)} on the rerun`
          }, over the limit ${ratioText(limit)} (baseline ${ratioText(baseline)} + ${
            (budgets.regression * 100).toFixed(0)
          } %)`,
        );
      }
    }
    const firstBreach = overAbsoluteLimit(run.means, budgets.limits.server).find(([b]) => b === id);
    if (firstBreach !== undefined) {
      const rerunMean = again.get(id);
      const [, mean, limit] = firstBreach;
      if (rerunMean === undefined || rerunMean > limit) {
        confirmed = true;
        problems.push(
          `${id}: mean ${mean.toFixed(2)} ms${
            rerunMean === undefined ? "" : ` and ${rerunMean.toFixed(2)} ms on the rerun`
          }, over the absolute limit of ${limit} ms (PERF-04)`,
        );
      }
    }
    if (!confirmed) cleared.push(id);
  }
  return { ratios, problems, missing, cleared };
}

/** The artifact `--artifact` writes and `bench:accept` reads. */
export interface BenchArtifact {
  readonly benchmarks: Readonly<Record<string, number>>;
  readonly raw: {
    readonly means: Readonly<Record<string, number>>;
    readonly runtime: string;
    readonly date: string;
  };
}

/** The artifact of a judged run (ratios rounded to 4 significant digits). */
export function benchArtifact(run: BenchRun, ratios: ReadonlyMap<string, number>): BenchArtifact {
  const sorted = <T>(entries: Iterable<[string, T]>) =>
    Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b)));
  return {
    benchmarks: sorted([...ratios].map(([id, ratio]) => [id, Number(ratio.toPrecision(4))])),
    raw: {
      means: sorted(run.means),
      runtime: `Deno ${Deno.version.deno} ${Deno.build.target}`,
      date: new Date().toISOString(),
    },
  };
}

/** Escapes a string for a `deno bench --filter "/.../"` regular expression. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** Runs `deno bench --json` on `paths` (names filtered by the regular expression `filter`). */
async function runDenoBench(paths: readonly string[], filter?: string): Promise<BenchMeans> {
  const args = [
    "bench",
    "--json",
    "--allow-read",
    ...(filter ? ["--filter", filter] : []),
    ...paths,
  ];
  const output = await new Deno.Command(Deno.execPath(), {
    args,
    cwd: REPO_ROOT,
    stdout: "piped",
    stderr: "inherit",
  }).output();
  const text = new TextDecoder().decode(output.stdout);
  if (!output.success && text.search(/^\{/m) < 0) {
    throw new Error(`deno bench failed (code ${output.code})`);
  }
  return parseDenoBench(text, REPO_ROOT);
}

/** True when `dotnet` runs and the server bench project exists. */
async function serverBenchAvailable(): Promise<boolean> {
  try {
    await Deno.stat(new URL(`${SERVER_BENCH_PROJECT}/`, REPO_ROOT));
    const probe = await new Deno.Command("dotnet", { args: ["--version"], stdout: "null" })
      .output();
    return probe.success;
  } catch {
    return false;
  }
}

/** Runs `deno task bench:server --json <temp file>` and reads its means. */
async function runServerBench(): Promise<BenchMeans> {
  const file = await Deno.makeTempFile({ suffix: ".json" });
  try {
    const output = await new Deno.Command(Deno.execPath(), {
      args: ["task", "bench:server", "--json", file],
      cwd: REPO_ROOT,
      stdout: "inherit",
      stderr: "inherit",
    }).output();
    if (!output.success) throw new Error(`deno task bench:server failed (code ${output.code})`);
    return parseServerBench(await Deno.readTextFile(file));
  } finally {
    await Deno.remove(file).catch(() => {});
  }
}

/** The command-line options. */
export interface BenchCheckArgs {
  readonly artifact?: string;
  readonly filter?: string;
}

/** Parses `--artifact <file>` and `--filter <substring>` (also as `--x=value`). */
export function parseBenchCheckArgs(args: readonly string[]): BenchCheckArgs {
  const result: { artifact?: string; filter?: string } = {};
  for (let i = 0; i < args.length; i++) {
    const [flag, inline] = args[i].split(/=(.*)/s, 2);
    if (flag !== "--artifact" && flag !== "--filter") {
      throw new Error(`unknown argument ${args[i]}`);
    }
    const value = inline ?? args[++i];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    result[flag === "--artifact" ? "artifact" : "filter"] = value;
  }
  return result;
}

const CALIBRATION_FILE = "tools/perf/calibration_bench.ts";

/** Steps 1 to 6; returns the exit code. */
async function main(args: readonly string[]): Promise<number> {
  const options = parseBenchCheckArgs(args);
  const budgets = await readBudgets();
  const nameFilter = options.filter === undefined
    ? undefined
    : `/^calibration$|${escapeRegExp(options.filter)}/`;
  const tsMeans = await runDenoBench(["packages/", "apps/", CALIBRATION_FILE], nameFilter);
  const server = await serverBenchAvailable();
  const serverMeans = server ? await runServerBench() : new Map<string, number>();
  if (!server) {
    console.log(`bench:check: no server benches (dotnet or ${SERVER_BENCH_PROJECT} missing)`);
  }
  const means: BenchMeans = new Map([...tsMeans, ...serverMeans]);
  if (options.filter !== undefined) {
    for (const id of [...means.keys()]) {
      if (id !== calibrationOf(id) && !id.includes(options.filter)) means.delete(id);
    }
  }
  if (!means.has(TS_CALIBRATION_ID)) throw new Error("the calibration bench did not run");
  const run = { means };
  const judgement = await judgeBenchmarks(run, budgets, (id) => {
    if (id.startsWith("server/")) return runServerBench();
    const [file, name] = [id.slice(0, id.lastIndexOf("#")), id.slice(id.lastIndexOf("#") + 1)];
    return runDenoBench(
      [file, CALIBRATION_FILE],
      `/^(calibration|${escapeRegExp(name)})$/`,
    );
  });
  console.log(
    `bench:check: ${judgement.ratios.size} benches, calibration ${
      means.get(TS_CALIBRATION_ID)!.toFixed(2)
    } ms`,
  );
  for (const id of judgement.cleared) {
    console.log(`- ${id}: over on the first run, cleared by the rerun`);
  }
  if (options.artifact !== undefined) {
    const artifact = benchArtifact(run, judgement.ratios);
    await Deno.writeTextFile(options.artifact, `${JSON.stringify(artifact, null, 2)}\n`);
    console.log(`bench:check wrote ${options.artifact}`);
  }
  if (judgement.missing.length > 0) {
    console.warn(toolchainErrors.missingBaseline({ ids: judgement.missing }).message);
  }
  if (judgement.problems.length > 0) {
    console.error(toolchainErrors.benchmarkOverBudget({ problems: judgement.problems }).message);
    return 1;
  }
  console.log("bench:check passed.");
  return 0;
}

if (import.meta.main) {
  try {
    Deno.exit(await main(Deno.args));
  } catch (error) {
    console.error(`bench:check: ${error instanceof Error ? error.message : String(error)}`);
    Deno.exit(1);
  }
}
