/**
 * `deno run -A tools/ci/failure_report.ts --artifacts <dir> --out <dir> [--advisory <prefixes>]`:
 * the `CI gate` job of `.github/workflows/ci.yml` (ADR 0130). Reads the run's jobs through `gh api`,
 * every `e2e-report-<shard>` artifact under `--artifacts`, and the logs of failed jobs that left no
 * `e2e-result.json`; writes `failures.json` and `summary.md` into `--out`, appends the summary to
 * `$GITHUB_STEP_SUMMARY`, prints up to ten `::error` annotations, and exits 1 when a job that is not
 * advisory failed, was cancelled or timed out. The gate is the run's one verdict.
 *
 * `--advisory` is a comma-separated list of job name prefixes whose failure is reported but does
 * not fail the gate (the Timing History; the benchmarks on pull requests).
 *
 * Needs `GITHUB_REPOSITORY`, `GITHUB_RUN_ID`, `GITHUB_SHA`, `GITHUB_EVENT_NAME`, `CI_REF` (the
 * branch) and a `GH_TOKEN` that may read the run's jobs and logs. `CI_E2E_ANY` is the `E2E plan`
 * job's `any` output (M24 §8): `false` writes "No e2e shard selected for these paths". The job
 * times give every shard's duration (`shard_durations.ts`; over the target a TAE9725 warning).
 *
 * @module
 */

import type { E2eResult } from "./e2e_result.ts";
import {
  annotations,
  buildCiReport,
  type CiJob,
  type JobLog,
  reportMarkdown,
  shardOfJob,
  type ShardReport,
  type TimingRecord,
  type VisualNewRecord,
} from "./ci_report.ts";

/** The most failed jobs whose logs are fetched. */
const MAX_LOGS = 20;

function option(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function gh(args: string[]): Promise<string> {
  const output = await new Deno.Command("gh", { args, stdout: "piped", stderr: "piped" }).output();
  if (!output.success) {
    throw new Error(`gh ${args.join(" ")}: ${new TextDecoder().decode(output.stderr).trim()}`);
  }
  return new TextDecoder().decode(output.stdout);
}

/** The latest attempt of every job of the run, the gate itself left out. */
export async function runJobs(
  repository: string,
  runId: string,
  gateName: string,
): Promise<CiJob[]> {
  const text = await gh([
    "api",
    "--paginate",
    `repos/${repository}/actions/runs/${runId}/jobs?filter=latest&per_page=100`,
    "--jq",
    ".jobs[] | {id, name, conclusion, url: .html_url, startedAt: .started_at, " +
    "completedAt: .completed_at, " +
    'failedStep: ([.steps[]? | select(.conclusion == "failure") | .name][0])}',
  ]);
  return text.split("\n").filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as CiJob)
    .filter((job) => job.name !== gateName);
}

async function readJsonLines<T>(path: string): Promise<T[]> {
  try {
    return (await Deno.readTextFile(path)).split("\n").filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as T);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return [];
    throw error;
  }
}

/** Every `e2e-report-<shard>` folder under `dir`. */
export async function shardReports(dir: string): Promise<ShardReport[]> {
  const reports: ShardReport[] = [];
  try {
    for await (const entry of Deno.readDir(dir)) {
      if (!entry.isDirectory || !entry.name.startsWith("e2e-report-")) continue;
      const folder = `${dir}/${entry.name}`;
      let result: E2eResult | null = null;
      try {
        result = JSON.parse(await Deno.readTextFile(`${folder}/e2e-result.json`));
      } catch (error) {
        if (!(error instanceof Deno.errors.NotFound)) throw error;
      }
      reports.push({
        shard: entry.name.slice("e2e-report-".length),
        result,
        timing: await readJsonLines<TimingRecord>(`${folder}/timing.jsonl`),
        visualNew: await readJsonLines<VisualNewRecord>(`${folder}/visual-new.jsonl`),
      });
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return reports.sort((a, b) => a.shard.localeCompare(b.shard));
}

/** Logs of the bad jobs the structured results do not explain. */
async function logsOf(
  repository: string,
  jobs: readonly CiJob[],
  shards: readonly ShardReport[],
): Promise<JobLog[]> {
  const withResult = new Set(shards.filter((report) => report.result !== null).map((r) => r.shard));
  const bad = jobs.filter((job) =>
    job.conclusion !== null && !["success", "skipped", "neutral"].includes(job.conclusion) &&
    !withResult.has(shardOfJob(job.name) ?? "")
  ).slice(0, MAX_LOGS);
  const logs: JobLog[] = [];
  for (const job of bad) {
    try {
      // Job logs hold ANSI colour codes; gh refuses to print them without this flag, and
      // cleanLogLine strips them afterwards.
      const text = await gh([
        "api",
        "--allow-escape-sequences",
        `repos/${repository}/actions/jobs/${job.id}/logs`,
      ]);
      logs.push({ jobId: job.id, lines: text.split("\n") });
    } catch (error) {
      console.warn(`no log for ${job.name}: ${error instanceof Error ? error.message : error}`);
    }
  }
  return logs;
}

async function main(args: readonly string[]): Promise<number> {
  const artifacts = option(args, "--artifacts") ?? "ci-artifacts";
  const out = option(args, "--out") ?? "ci-failures";
  const advisory = (option(args, "--advisory") ?? "").split(",").map((p) => p.trim())
    .filter((p) => p !== "");
  const repository = required("GITHUB_REPOSITORY");
  const runId = required("GITHUB_RUN_ID");
  const server = Deno.env.get("GITHUB_SERVER_URL") ?? "https://github.com";
  const run = {
    id: runId,
    url: `${server}/${repository}/actions/runs/${runId}`,
    sha: required("GITHUB_SHA"),
    ref: required("CI_REF"),
    event: required("GITHUB_EVENT_NAME"),
  };

  const jobs = await runJobs(repository, runId, Deno.env.get("CI_GATE_JOB_NAME") ?? "CI gate");
  const shards = await shardReports(artifacts);
  const logs = await logsOf(repository, jobs, shards);
  // M24 §8: the plan's `any` output; "false" means the e2e job was skipped on purpose.
  const noE2eShards = Deno.env.get("CI_E2E_ANY") === "false";
  const report = buildCiReport({ run, jobs, shards, logs, advisory, noE2eShards });

  const markdown = reportMarkdown(report);
  await Deno.mkdir(out, { recursive: true });
  await Deno.writeTextFile(`${out}/failures.json`, `${JSON.stringify(report, null, 2)}\n`);
  await Deno.writeTextFile(`${out}/summary.md`, markdown);
  const summaryFile = Deno.env.get("GITHUB_STEP_SUMMARY");
  if (summaryFile) await Deno.writeTextFile(summaryFile, markdown, { append: true });
  for (const line of annotations(report)) console.log(line);
  console.log(markdown);
  return report.verdict === "pass" ? 0 : 1;
}

if (import.meta.main) Deno.exit(await main(Deno.args));
