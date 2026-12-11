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
 *    absolute TypeScript limits (M23 §9.1): each bench of `limits.benchmarks.absoluteMs`,
 *    converted to reference ms (`mean × referenceCalibrationMs / runCalibrationMean`), is at most
 *    its limit (confirmed by a rerun as well); while `referenceCalibrationMs` is 0 they are not
 *    checked and listed with TAE9719 (a warning);
 * 5. `--artifact` gets `{ benchmarks: { id: ratio }, raw: { means, ... } }`, what `bench:accept`
 *    reads;
 * 6. a bench without a baseline is listed with TAE9719 (a warning) and passes;
 * 7. a bench that threw, and a baseline whose bench did not run (renamed, deleted or crashed),
 *    fail with TAE9717.
 *
 * `--filter <substring>` keeps the benches whose id (`<path>#<name>`) contains the substring: a
 * bench file whose path contains it runs whole, the other bench files run only their benches whose
 * name contains it. A filter that matches no bench fails.
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { type PerfBudgets, readBudgets } from "./budgets.ts";
import {
  type BenchMeans,
  calibratedRatios,
  calibrationOf,
  failedDenoBenches,
  parseDenoBench,
  parseServerBench,
  referenceMs,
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
  /** Benches that threw instead of producing a mean (TAE9717). */
  readonly failed?: readonly string[];
  /**
   * Which baselines this run was meant to measure (default: all). A baseline it should have
   * measured but did not is a failure; `bench:check` excludes the server benches when they did not
   * run and the baselines outside `--filter`.
   */
  readonly expected?: (id: string) => boolean;
}

/** What {@link judgeBenchmarks} decided. */
export interface BenchJudgement {
  /** Calibrated Ratios of the first run (written to the artifact). */
  readonly ratios: Map<string, number>;
  /** Confirmed regressions and absolute limit breaches (TAE9717). */
  readonly problems: string[];
  /** Benches without a baseline (TAE9719). */
  readonly missing: string[];
  /** Expected baselines without a measurement (also listed in `problems`). */
  readonly absent: string[];
  /** Benches over the limit in the first run that the rerun cleared. */
  readonly cleared: string[];
  /**
   * Measured benches with an absolute TS limit that was not checked because
   * `limits.benchmarks.referenceCalibrationMs` is 0 (listed with TAE9719, a warning).
   */
  readonly uncalibrated: string[];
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
 * The absolute TS limit breaches of a run (M23 §9.1): `[id, reference ms, limit]` for each bench
 * of `limits.absoluteMs` whose mean converted to reference ms is over its limit. Nothing while
 * `limits.referenceCalibrationMs` is 0.
 */
export function overReferenceLimit(
  means: BenchMeans,
  limits: PerfBudgets["limits"]["benchmarks"],
): [string, number, number][] {
  const breaches: [string, number, number][] = [];
  for (const [id, limit] of Object.entries(limits.absoluteMs)) {
    const reference = referenceMs(id, means, limits.referenceCalibrationMs);
    if (reference !== null && reference > limit) breaches.push([id, reference, limit]);
  }
  return breaches;
}

/** The measured benches whose absolute TS limit is not checked (no reference calibration yet). */
export function uncalibratedLimits(
  means: BenchMeans,
  limits: PerfBudgets["limits"]["benchmarks"],
): string[] {
  if (limits.referenceCalibrationMs > 0) return [];
  return Object.keys(limits.absoluteMs).filter((id) => means.has(id)).sort();
}

/**
 * Steps 2 to 4, 6 and 7: ratios, the confirmation rerun (`rerun(id)` measures that bench again with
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
  const failed = [...(run.failed ?? [])].sort();
  for (const id of failed) {
    problems.push(`${id}: the bench threw and produced no measurement`);
  }
  const expected = run.expected ?? (() => true);
  const absent = Object.keys(budgets.benchmarks).filter((id) =>
    expected(id) && !ratios.has(id) && !failed.includes(id)
  ).sort();
  for (const id of absent) {
    problems.push(
      `${id}: has a baseline in tools/perf/budgets.json but did not run (renamed or deleted? ` +
        "accept new baselines with deno task bench:accept)",
    );
  }
  const suspects = new Set([
    ...overRegression(ratios, budgets.benchmarks, budgets.regression),
    ...overAbsoluteLimit(run.means, budgets.limits.server).map(([id]) => id),
    ...overReferenceLimit(run.means, budgets.limits.benchmarks).map(([id]) => id),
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
    const referenceBreach = overReferenceLimit(run.means, budgets.limits.benchmarks)
      .find(([b]) => b === id);
    if (referenceBreach !== undefined) {
      const [, reference, limit] = referenceBreach;
      const rerunReference = referenceMs(
        id,
        again,
        budgets.limits.benchmarks.referenceCalibrationMs,
      );
      if (rerunReference === null || rerunReference > limit) {
        confirmed = true;
        problems.push(
          `${id}: ${reference.toFixed(2)} reference ms${
            rerunReference === null ? "" : ` and ${rerunReference.toFixed(2)} on the rerun`
          }, over the absolute limit of ${limit} ms (M23 §9.1; mean × ${budgets.limits.benchmarks.referenceCalibrationMs} ms reference calibration / this run's calibration)`,
        );
      }
    }
    if (!confirmed) cleared.push(id);
  }
  const uncalibrated = uncalibratedLimits(run.means, budgets.limits.benchmarks);
  return { ratios, problems, missing, absent, cleared, uncalibrated };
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

/** What one `deno bench --json` run measured, and which of its benches threw. */
interface DenoBenchRun {
  readonly means: BenchMeans;
  readonly failed: string[];
}

/** Runs `deno bench --json` on `paths` (names filtered by the regular expression `filter`). */
async function runDenoBench(paths: readonly string[], filter?: string): Promise<DenoBenchRun> {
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
  return { means: parseDenoBench(text, REPO_ROOT), failed: failedDenoBenches(text, REPO_ROOT) };
}

/** True for a file `deno bench` picks up in a directory (`{*_,*.,}bench.{js,mjs,ts,mts,jsx,tsx}`). */
export function isBenchFile(name: string): boolean {
  return /(^|[_.])bench\.(js|mjs|ts|mts|jsx|tsx)$/.test(name);
}

/** Directories `deno bench` never enters here (the root `deno.json` excludes them). */
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", ".toyart"]);

/** The bench files under `roots` (repo-relative directories), as repo-relative paths, sorted. */
async function listBenchFiles(roots: readonly string[]): Promise<string[]> {
  const files: string[] = [];
  const visit = async (directory: string) => {
    for await (const entry of Deno.readDir(new URL(directory, REPO_ROOT))) {
      if (entry.isDirectory) {
        if (!SKIPPED_DIRECTORIES.has(entry.name) && !entry.name.startsWith(".")) {
          await visit(`${directory}${entry.name}/`);
        }
      } else if (entry.isFile && isBenchFile(entry.name)) {
        files.push(`${directory}${entry.name}`);
      }
    }
  };
  for (const root of roots) await visit(root);
  return files.sort();
}

/**
 * How `--filter <substring>` runs `files`: the files whose path contains the substring run whole
 * (`wholeFiles`), the rest run only the benches whose name contains it (`namedFiles`), so every
 * bench whose id `<path>#<name>` contains it is measured.
 */
export function splitByFilter(
  files: readonly string[],
  filter: string,
): { wholeFiles: string[]; namedFiles: string[] } {
  return {
    wholeFiles: files.filter((file) => file.includes(filter)),
    namedFiles: files.filter((file) => !file.includes(filter)),
  };
}

/** The TypeScript benches of step 1: everything, or what `--filter` selects (calibration included). */
async function runTypeScriptBenches(filter: string | undefined): Promise<DenoBenchRun> {
  if (filter === undefined) return await runDenoBench([...BENCH_ROOTS, CALIBRATION_FILE]);
  const { wholeFiles, namedFiles } = splitByFilter(await listBenchFiles(BENCH_ROOTS), filter);
  const whole = await runDenoBench([...wholeFiles, CALIBRATION_FILE]);
  if (namedFiles.length === 0) return whole;
  // deno bench --filter matches bench names only.
  const named = await runDenoBench(namedFiles, `/${escapeRegExp(filter)}/`);
  return {
    means: new Map([...whole.means, ...named.means]),
    failed: [...whole.failed, ...named.failed],
  };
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
/** The directories whose benches `bench:check` runs. */
const BENCH_ROOTS = ["packages/", "apps/"] as const;

/** Steps 1 to 6; returns the exit code. */
async function main(args: readonly string[]): Promise<number> {
  const options = parseBenchCheckArgs(args);
  const budgets = await readBudgets();
  const filter = options.filter;
  const ts = await runTypeScriptBenches(filter);
  const server = await serverBenchAvailable();
  const serverMeans = server ? await runServerBench() : new Map<string, number>();
  if (!server) {
    console.log(`bench:check: no server benches (dotnet or ${SERVER_BENCH_PROJECT} missing)`);
  }
  const means: BenchMeans = new Map([...ts.means, ...serverMeans]);
  const failed = ts.failed.filter((id) => filter === undefined || id.includes(filter));
  if (filter !== undefined) {
    for (const id of [...means.keys()]) {
      if (id !== calibrationOf(id) && !id.includes(filter)) means.delete(id);
    }
  }
  if (!means.has(TS_CALIBRATION_ID)) throw new Error("the calibration bench did not run");
  if (filter !== undefined && failed.length === 0 && calibratedRatios(means).size === 0) {
    throw new Error(`no bench id contains --filter ${JSON.stringify(filter)}`);
  }
  const run: BenchRun = {
    means,
    failed,
    expected: (id) =>
      (server || !id.startsWith("server/")) && (filter === undefined || id.includes(filter)),
  };
  const judgement = await judgeBenchmarks(run, budgets, async (id) => {
    if (id.startsWith("server/")) return await runServerBench();
    const [file, name] = [id.slice(0, id.lastIndexOf("#")), id.slice(id.lastIndexOf("#") + 1)];
    const again = await runDenoBench(
      [file, CALIBRATION_FILE],
      `/^(calibration|${escapeRegExp(name)})$/`,
    );
    return again.means;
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
  if (judgement.uncalibrated.length > 0) {
    // M23 §9.1: no reference calibration yet, so the absolute TS limits are not checked.
    console.warn(
      toolchainErrors.missingBaseline({
        ids: judgement.uncalibrated.map((id) =>
          `limits.benchmarks.referenceCalibrationMs (0: the absolute limit of ${id} is not checked)`
        ),
      }).message,
    );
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
