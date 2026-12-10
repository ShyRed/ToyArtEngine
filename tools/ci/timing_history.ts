/**
 * The nightly **Timing History** (QA-27, M24 §9): `deno task ci:history --previous <dir>
 * --artifacts <dir> --out <dir>`, run by the `timing-history` job of `.github/workflows/ci.yml`
 * on the schedule only.
 *
 * 1. `--previous` holds the `timing-history` artifact of the previous scheduled run (downloaded by
 *    the job); when it has no `timing-history.jsonl`, a new history starts (TAE9727, a warning).
 * 2. One Night is appended: the Timing Budgets of every shard's `timing.jsonl`, the shard
 *    durations (`shard_durations.ts`, from the run's jobs when `GITHUB_RUN_ID` is set) and the
 *    benchmark ratios of `bench-results/bench.json`, all under `--artifacts`.
 * 3. The last {@link MAX_NIGHTS} Nights are kept in `timing-history.jsonl` in `--out`.
 * 4. `timing-history.md` lists per value the last value, the 7-night and 30-night medians and a
 *    drift flag; it is also appended to `$GITHUB_STEP_SUMMARY`. The job is advisory in the gate.
 *
 * @module
 */

import type { TimingRecord } from "./ci_report.ts";
import { runJobs, shardReports } from "./failure_report.ts";
import { type ShardDuration, shardDurations } from "./shard_durations.ts";

/** One nightly run's measurements. */
export interface Night {
  /** ISO date (`YYYY-MM-DD`) of the run. */
  readonly date: string;
  readonly runId: string;
  readonly sha: string;
  /** Timing Budget name → measured ms (the largest when several shards measured it). */
  readonly timings: Readonly<Record<string, number>>;
  /** Shard name → job minutes. */
  readonly shards: Readonly<Record<string, number>>;
  /** Benchmark id → Calibrated Ratio. */
  readonly benchmarks: Readonly<Record<string, number>>;
}

/** The most Nights kept. */
export const MAX_NIGHTS = 90;
/** A value drifts when its 7-night median exceeds its 30-night median by this factor (TUNED). */
export const DRIFT_FACTOR = 1.15;
/** The fewest Nights with the value in the 30-night window before a drift is flagged. */
export const DRIFT_MIN_NIGHTS = 10;

/** The history file name. */
export const HISTORY_FILE = "timing-history.jsonl";
/** The Markdown file name. */
export const HISTORY_MARKDOWN_FILE = "timing-history.md";

/** The Nights of a `timing-history.jsonl` text, oldest first. */
export function parseHistory(text: string): Night[] {
  return text.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line));
}

/** `history` with `night` appended, cut to the last `max` Nights. */
export function appendNight(
  history: readonly Night[],
  night: Night,
  max: number = MAX_NIGHTS,
): Night[] {
  return [...history, night].slice(-max);
}

/** The `timing-history.jsonl` text of `history`. */
export function formatHistory(history: readonly Night[]): string {
  return history.map((night) => `${JSON.stringify(night)}\n`).join("");
}

/** What one Night is built from. */
export interface NightInput {
  readonly date: string;
  readonly runId: string;
  readonly sha: string;
  readonly timing: readonly TimingRecord[];
  readonly shards: readonly ShardDuration[];
  /** `bench-results/bench.json`'s `benchmarks`, or null when the bench job left none. */
  readonly benchmarks: Readonly<Record<string, number>> | null;
}

/** One Night from this run's records. */
export function nightFrom(input: NightInput): Night {
  const timings: Record<string, number> = {};
  for (const record of input.timing) {
    if (!Number.isFinite(record.measuredMs)) continue;
    timings[record.name] = Math.max(timings[record.name] ?? -Infinity, record.measuredMs);
  }
  const shards: Record<string, number> = {};
  for (const shard of input.shards) shards[shard.name] = shard.jobMinutes;
  return {
    date: input.date,
    runId: input.runId,
    sha: input.sha,
    timings,
    shards,
    benchmarks: { ...(input.benchmarks ?? {}) },
  };
}

/** The median of `values` (the mean of the middle two for an even count); NaN when empty. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** One value's row in `timing-history.md`. */
export interface HistoryRow {
  /** `timing`, `shard` or `benchmark`. */
  readonly kind: "timing" | "shard" | "benchmark";
  readonly name: string;
  readonly last: number;
  readonly median7: number;
  readonly median30: number;
  /** Nights in the 30-night window that measured the value. */
  readonly nights30: number;
  readonly drift: boolean;
}

const KINDS = [["timing", "timings"], ["shard", "shards"], ["benchmark", "benchmarks"]] as const;

/**
 * Every value of the last 30 Nights with its last value and medians. A value drifts when at least
 * {@link DRIFT_MIN_NIGHTS} of the last 30 Nights measured it and its 7-night median exceeds the
 * 30-night median × {@link DRIFT_FACTOR}. Drifting rows first, then by kind and name.
 */
export function historyRows(history: readonly Night[]): HistoryRow[] {
  const last30 = history.slice(-30);
  const last7 = history.slice(-7);
  const rows: HistoryRow[] = [];
  for (const [kind, field] of KINDS) {
    const names = new Set(last30.flatMap((night) => Object.keys(night[field])));
    for (const name of names) {
      const values = (nights: readonly Night[]) =>
        nights.map((night) => night[field][name]).filter((value) => value !== undefined);
      const all = values(last30);
      const recent = values(last7);
      const median7 = median(recent);
      const median30 = median(all);
      rows.push({
        kind,
        name,
        last: all[all.length - 1],
        median7,
        median30,
        nights30: all.length,
        drift: all.length >= DRIFT_MIN_NIGHTS && median7 > median30 * DRIFT_FACTOR,
      });
    }
  }
  return rows.sort((a, b) =>
    Number(b.drift) - Number(a.drift) || KINDS.findIndex(([k]) => k === a.kind) -
      KINDS.findIndex(([k]) => k === b.kind) ||
    a.name.localeCompare(b.name)
  );
}

const UNITS: Record<HistoryRow["kind"], string> = { timing: "ms", shard: "min", benchmark: "" };

function number(value: number, kind: HistoryRow["kind"]): string {
  if (!Number.isFinite(value)) return "";
  const text = kind === "timing"
    ? String(Math.round(value))
    : value.toFixed(kind === "shard" ? 2 : 3);
  return UNITS[kind] === "" ? text : `${text} ${UNITS[kind]}`;
}

/** `timing-history.md`. */
export function historyMarkdown(history: readonly Night[]): string {
  const rows = historyRows(history);
  const drifting = rows.filter((row) => row.drift).length;
  const first = history[0]?.date ?? "";
  const lastNight = history[history.length - 1];
  const out = [
    "## Timing History",
    "",
    `${history.length} Night(s) from ${first} to ${lastNight?.date ?? ""} (run ${
      lastNight?.runId ?? ""
    }). ${drifting} value(s) drifting: 7-night median over the 30-night median × ${DRIFT_FACTOR}` +
    ` with at least ${DRIFT_MIN_NIGHTS} Nights.`,
    "",
    "| Value | Last | 7-night median | 30-night median | Nights | Drift |",
    "| - | - | - | - | - | - |",
  ];
  for (const row of rows) {
    out.push(
      `| ${row.kind}: ${row.name.replaceAll("|", "\\|")} | ${number(row.last, row.kind)} | ${
        number(row.median7, row.kind)
      } | ${number(row.median30, row.kind)} | ${row.nights30} | ${row.drift ? "drift" : ""} |`,
    );
  }
  return `${out.join("\n")}\n`;
}

/** The TAE9727 warning. */
export const NO_PREVIOUS_HISTORY =
  "TAE9727 no previous timing history (the previous nightly artifact expired, or the chain is " +
  "new): a new Timing History starts";

/**
 * The previous history from the text of the previous `timing-history.jsonl`, or an empty one and
 * the TAE9727 warning when there is none.
 */
export function previousHistory(
  text: string | null,
): { readonly history: Night[]; readonly warning: string | null } {
  if (text === null) return { history: [], warning: NO_PREVIOUS_HISTORY };
  return { history: parseHistory(text), warning: null };
}

async function readOptional(path: string): Promise<string | null> {
  try {
    return await Deno.readTextFile(path);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
}

function option(args: readonly string[], name: string, fallback: string): string {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
}

/** This run's shard durations from its jobs (`gh api`), or none outside CI or on an error. */
async function runShardDurations(artifacts: string): Promise<ShardDuration[]> {
  const repository = Deno.env.get("GITHUB_REPOSITORY");
  const runId = Deno.env.get("GITHUB_RUN_ID");
  if (!repository || !runId) return [];
  try {
    const jobs = await runJobs(repository, runId, "Timing history");
    return shardDurations(jobs, await shardReports(artifacts));
  } catch (error) {
    console.warn(`no shard durations: ${error instanceof Error ? error.message : error}`);
    return [];
  }
}

async function main(args: readonly string[]): Promise<void> {
  const previous = option(args, "--previous", "timing-history-previous");
  const artifacts = option(args, "--artifacts", "ci-artifacts");
  const out = option(args, "--out", "timing-history");
  const loaded = previousHistory(await readOptional(`${previous}/${HISTORY_FILE}`));
  if (loaded.warning !== null) console.log(`::warning title=TAE9727::${loaded.warning}`);
  const reports = await shardReports(artifacts);
  const bench = await readOptional(`${artifacts}/bench-results/bench.json`);
  const night = nightFrom({
    date: new Date().toISOString().slice(0, 10),
    runId: Deno.env.get("GITHUB_RUN_ID") ?? "local",
    sha: Deno.env.get("GITHUB_SHA") ?? "",
    timing: reports.flatMap((report) => report.timing),
    shards: await runShardDurations(artifacts),
    benchmarks: bench === null ? null : JSON.parse(bench).benchmarks ?? null,
  });
  const history = appendNight(loaded.history, night);
  const markdown = historyMarkdown(history);
  await Deno.mkdir(out, { recursive: true });
  await Deno.writeTextFile(`${out}/${HISTORY_FILE}`, formatHistory(history));
  await Deno.writeTextFile(`${out}/${HISTORY_MARKDOWN_FILE}`, markdown);
  const summary = Deno.env.get("GITHUB_STEP_SUMMARY");
  if (summary) await Deno.writeTextFile(summary, markdown, { append: true });
  console.log(markdown);
}

if (import.meta.main) await main(Deno.args);
