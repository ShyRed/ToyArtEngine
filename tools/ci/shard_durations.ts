/**
 * Shard durations for the CI Failure Report (PERF-20, M24 §7.1): each e2e job's minutes from its
 * `startedAt`/`completedAt` (the run's job list, fetched by `failure_report.ts`) next to its
 * shard's `deno task e2e` seconds (`e2e-result.json` `elapsedMs`). A shard over
 * {@link SHARD_LIMIT_MINUTES} is listed on pull requests and pushes and fails the CI gate on the
 * nightly schedule with TAE9725 (ADR 0130's timing rule); the advisory shards (the llvmpipe
 * trial) never fail it.
 *
 * @module
 */

import type { CiJob, ShardReport } from "./ci_report.ts";

/** The time limit of one e2e shard's job, minutes (TAE9725). */
export const SHARD_LIMIT_MINUTES = 8;

/** Shards over this many minutes are listed in the summary's "Shard durations" table. */
export const SHARD_LISTED_MINUTES = 6;

/** One e2e shard's time in a run (`failures.json` `shards`). */
export interface ShardDuration {
  readonly name: string;
  /** The job's wall-clock minutes, setup included (two decimals). */
  readonly jobMinutes: number;
  /** The shard's `deno task e2e` seconds, or null when it left no `e2e-result.json`. */
  readonly e2eSeconds: number | null;
  /** `jobMinutes` > {@link SHARD_LIMIT_MINUTES}. */
  readonly overLimit: boolean;
}

/** The e2e shard name of a job named `E2E (<shard>)`, or null. */
function shardName(jobName: string): string | null {
  const match = /^E2E \((.+)\)$/.exec(jobName);
  return match === null ? null : match[1];
}

/** Minutes between two ISO times, or null when either is missing or invalid. */
function minutesBetween(start: string | null | undefined, end: string | null | undefined) {
  if (!start || !end) return null;
  const ms = Date.parse(end) - Date.parse(start);
  return Number.isFinite(ms) && ms >= 0 ? ms / 60_000 : null;
}

/**
 * The duration of every e2e job that ran (a skipped job or one without times is left out), sorted
 * by `jobMinutes` descending (ties: by name).
 */
export function shardDurations(
  jobs: readonly CiJob[],
  shards: readonly ShardReport[],
): ShardDuration[] {
  const results = new Map(shards.map((report) => [report.shard, report.result]));
  const durations: ShardDuration[] = [];
  for (const job of jobs) {
    const name = shardName(job.name);
    if (name === null || job.conclusion === "skipped") continue;
    const minutes = minutesBetween(job.startedAt, job.completedAt);
    if (minutes === null) continue;
    const elapsedMs = results.get(name)?.elapsedMs;
    durations.push({
      name,
      jobMinutes: Math.round(minutes * 100) / 100,
      e2eSeconds: elapsedMs === undefined ? null : Math.round(elapsedMs / 1000),
      overLimit: minutes > SHARD_LIMIT_MINUTES,
    });
  }
  return durations.sort((a, b) => b.jobMinutes - a.jobMinutes || a.name.localeCompare(b.name));
}

/**
 * The shards that fail the gate with TAE9725: over the limit, not advisory, and only on the
 * nightly `schedule` event.
 */
export function shardsFailingLimit(
  durations: readonly ShardDuration[],
  event: string,
  isAdvisory: (jobName: string) => boolean,
): ShardDuration[] {
  if (event !== "schedule") return [];
  return durations.filter((shard) => shard.overLimit && !isAdvisory(`E2E (${shard.name})`));
}

/** The TAE9725 message of one shard. */
export function shardLimitMessage(shard: ShardDuration): string {
  return `TAE9725 shard ${shard.name} ran ${shard.jobMinutes.toFixed(1)} min, over its ` +
    `${SHARD_LIMIT_MINUTES}-minute limit: rebalance it (apps/sandbox/e2e/shard_weights.json) or split it`;
}

/**
 * The summary's "Shard durations" section: every shard over {@link SHARD_LISTED_MINUTES} or over
 * the limit, or nothing when there is none.
 */
export function shardDurationsMarkdown(
  durations: readonly ShardDuration[],
  event: string,
): string[] {
  const listed = durations.filter((shard) =>
    shard.overLimit || shard.jobMinutes > SHARD_LISTED_MINUTES
  );
  if (listed.length === 0) return [];
  const rule = event === "schedule"
    ? "over the limit fails the nightly gate (TAE9725)"
    : "over the limit is reported here and fails only the nightly run (TAE9725)";
  const out = [
    "",
    `### Shard durations (over ${SHARD_LISTED_MINUTES} min; limit ${SHARD_LIMIT_MINUTES} min, ${rule})`,
    "",
    "| Shard | Job | deno task e2e | Over the limit |",
    "| - | - | - | - |",
  ];
  for (const shard of listed) {
    out.push(
      `| ${shard.name} | ${shard.jobMinutes.toFixed(1)} min | ${
        shard.e2eSeconds === null ? "" : `${shard.e2eSeconds} s`
      } | ${shard.overLimit ? "yes" : ""} |`,
    );
  }
  return out;
}
