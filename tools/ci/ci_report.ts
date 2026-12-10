/**
 * The CI Failure Report (ADR 0130): one verdict and one list of everything that went wrong in a
 * workflow run, built by the `CI gate` job from the run's jobs, every e2e shard's
 * `e2e-result.json`, timing records and new visual cases, and the logs of jobs that left no
 * result. Written as `failures.json` (for agents) and a Markdown job summary (for people).
 * Version 2 (M24 §7.1) adds every e2e shard's duration (`shard_durations.ts`, TAE9725 on the
 * nightly schedule) and notes a run whose plan selected no e2e shard (M24 §8).
 *
 * @module
 */

import type { E2eFailure, E2eResult } from "./e2e_result.ts";
import { firstFailureLine } from "./junit.ts";
import {
  type ShardDuration,
  shardDurations,
  shardDurationsMarkdown,
  shardLimitMessage,
  shardsFailingLimit,
} from "./shard_durations.ts";

/** One job of the run as the GitHub API lists it (the gate itself left out). */
export interface CiJob {
  readonly id: number;
  readonly name: string;
  /** `success`, `failure`, `cancelled`, `skipped`, `timed_out`, ... */
  readonly conclusion: string | null;
  readonly url: string;
  /** The name of the first step that failed, or null. */
  readonly failedStep: string | null;
  /** ISO start and end of the job (M24 §7.1); absent or null when it did not run. */
  readonly startedAt?: string | null;
  readonly completedAt?: string | null;
}

/** A timing budget line of `timing.jsonl` (`apps/sandbox/e2e/timing_budget.ts`). */
export interface TimingRecord {
  readonly name: string;
  readonly measuredMs: number;
  readonly limitMs: number;
  readonly over: boolean;
  readonly detail?: string | null;
  readonly shard: string | null;
}

/** A QA-04 case without a baseline that captured the same twice (`visual-new.jsonl`). */
export interface VisualNewRecord {
  readonly case: string;
  readonly key: string;
  readonly shard: string | null;
}

/** What one shard's report artifact held. */
export interface ShardReport {
  readonly shard: string;
  readonly result: E2eResult | null;
  readonly timing: readonly TimingRecord[];
  readonly visualNew: readonly VisualNewRecord[];
}

/** Lines read from the log of a failed job that left no `e2e-result.json`. */
export interface JobLog {
  readonly jobId: number;
  readonly lines: readonly string[];
}

/** One test in the report. */
export interface ReportedTest extends E2eFailure {
  readonly shard: string;
  readonly kind: "failed" | "flaky" | "quarantined" | "cut-off";
  /** The command that reruns just this test in CI. */
  readonly rerun: string;
}

/** One job in the report. */
export interface ReportedJob {
  readonly name: string;
  readonly conclusion: string;
  readonly url: string;
  readonly advisory: boolean;
  readonly failedStep: string | null;
  /** Error lines from its log (for jobs that left no structured result). */
  readonly errorLines: readonly string[];
  readonly rerun: string;
}

/** `failures.json`. */
export interface CiReport {
  readonly version: 2;
  readonly run: {
    readonly id: string;
    readonly url: string;
    readonly sha: string;
    readonly ref: string;
    readonly event: string;
  };
  readonly verdict: "pass" | "fail";
  readonly jobs: readonly ReportedJob[];
  readonly tests: readonly ReportedTest[];
  readonly timingOverBudget: readonly TimingRecord[];
  readonly visualNew: readonly VisualNewRecord[];
  /** Every e2e shard's job minutes and e2e seconds, longest first (M24 §7.1). */
  readonly shards: readonly ShardDuration[];
  /** The shards that fail the gate with TAE9725 (over the limit, not advisory, nightly only). */
  readonly shardsFailingLimit: readonly string[];
  /** The plan selected no e2e shard for the changed paths, so the `e2e` job was skipped (M24 §8). */
  readonly noE2eShards: boolean;
}

/** The inputs of {@link buildCiReport}. */
export interface CiReportInput {
  readonly run: CiReport["run"];
  readonly jobs: readonly CiJob[];
  readonly shards: readonly ShardReport[];
  readonly logs: readonly JobLog[];
  /** Job name prefixes whose failure is reported but does not fail the gate. */
  readonly advisory: readonly string[];
  /** The `E2E plan` selected no shard (`any` was `"false"`): a skipped `e2e` job passes. */
  readonly noE2eShards?: boolean;
}

const BAD_CONCLUSIONS = new Set(["failure", "cancelled", "timed_out", "startup_failure"]);
const MAX_ERROR_LINES = 8;

/** The e2e shard name of a job named `E2E (<shard>)`, or null. */
export function shardOfJob(name: string): string | null {
  const match = /^E2E \((.+)\)$/.exec(name);
  return match === null ? null : match[1];
}

/** A log line without its timestamp prefix and ANSI colours. */
export function cleanLogLine(line: string): string {
  // deno-lint-ignore no-control-regex
  return line.replace(/\x1b\[[0-9;]*m/g, "").replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, "").trimEnd();
}

/**
 * From the log of an e2e job that left no result (a timeout, a crash): the tests that printed
 * `FAILED`, and the test that was still running when the log ends (`name ...` without an outcome).
 */
export function testsFromLog(
  lines: readonly string[],
): { failed: string[]; running: string | null } {
  const failed: string[] = [];
  let running: string | null = null;
  for (const raw of lines) {
    const line = cleanLogLine(raw);
    const outcome = /^(\S.*?) \.\.\. (ok|FAILED|ignored)\b/.exec(line);
    if (outcome !== null) {
      if (outcome[2] === "FAILED" && !failed.includes(outcome[1])) failed.push(outcome[1]);
      if (running === outcome[1]) running = null;
      continue;
    }
    const started = /^(\S.*?) \.\.\.$/.exec(line);
    if (started !== null) running = started[1];
  }
  return { failed, running };
}

/** Up to {@link MAX_ERROR_LINES} distinct lines of a failed job's log that look like errors. */
export function errorLinesFromLog(lines: readonly string[]): string[] {
  const found: string[] = [];
  for (const raw of lines) {
    const line = cleanLogLine(raw).trim();
    if (line === "" || line.startsWith("##[group]") || line.startsWith("##[endgroup]")) continue;
    if (
      !/(^##\[error\]|\berror\b|\bFAILED\b|\bpanicked\b|Process completed with exit code)/i.test(
        line,
      )
    ) {
      continue;
    }
    const text = line.replace(/^##\[error\]/, "").slice(0, 300);
    if (!found.includes(text)) found.push(text);
  }
  return found.slice(-MAX_ERROR_LINES);
}

function shellQuote(text: string): string {
  return `'${text.replaceAll("'", `'"'"'`)}'`;
}

/** The command that reruns one test of one shard in CI (a `workflow_dispatch` of ci.yml). */
export function testRerunCommand(ref: string, shard: string, test: string): string {
  const exact = `/^${test.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$/`;
  return `gh workflow run ci.yml --ref ${shellQuote(ref)} -f shards=${
    shellQuote(shard)
  } -f filter=${shellQuote(exact)}`;
}

/** The command that reruns one job of this run. */
export function jobRerunCommand(runId: string, jobId: number): string {
  return `gh run rerun ${runId} --job ${jobId}`;
}

/** Build the report: every bad job, every failed, flaky, quarantined or cut-off test, the verdict. */
export function buildCiReport(input: CiReportInput): CiReport {
  const shardReports = new Map(input.shards.map((report) => [report.shard, report]));
  const logs = new Map(input.logs.map((log) => [log.jobId, log.lines]));
  const isAdvisory = (name: string) => input.advisory.some((prefix) => name.startsWith(prefix));
  const tests: ReportedTest[] = [];
  const jobs: ReportedJob[] = [];

  for (const report of input.shards) {
    const result = report.result;
    if (result === null) continue;
    const add = (kind: ReportedTest["kind"], failures: readonly E2eFailure[]) => {
      for (const failure of failures) {
        tests.push({
          ...failure,
          shard: report.shard,
          kind,
          rerun: testRerunCommand(input.run.ref, report.shard, failure.name.split(" > ")[0]),
        });
      }
    };
    add("failed", result.failed);
    add("flaky", result.flaky);
    add("quarantined", result.quarantined);
  }

  for (const job of input.jobs) {
    const conclusion = job.conclusion ?? "unknown";
    if (!BAD_CONCLUSIONS.has(conclusion)) continue;
    const shard = shardOfJob(job.name);
    const result = shard === null ? null : shardReports.get(shard)?.result ?? null;
    const lines = logs.get(job.id) ?? [];
    let errorLines: string[] = [];
    if (shard !== null && result === null) {
      const fromLog = testsFromLog(lines);
      for (const name of fromLog.failed) {
        tests.push({
          file: "",
          name,
          line: null,
          message: "FAILED (from the job log: the shard left no e2e-result.json)",
          shard,
          kind: "failed",
          rerun: testRerunCommand(input.run.ref, shard, name.split(" > ")[0]),
        });
      }
      if (fromLog.running !== null) {
        tests.push({
          file: "",
          name: fromLog.running,
          line: null,
          message: `still running when the job ended (${conclusion})`,
          shard,
          kind: "cut-off",
          rerun: testRerunCommand(input.run.ref, shard, fromLog.running.split(" > ")[0]),
        });
      }
      errorLines = errorLinesFromLog(lines);
    } else if (result !== null && result.runError !== null) {
      errorLines = [result.runError];
    } else if (shard === null) {
      errorLines = errorLinesFromLog(lines);
    }
    jobs.push({
      name: job.name,
      conclusion,
      url: job.url,
      advisory: isAdvisory(job.name),
      failedStep: job.failedStep,
      errorLines,
      rerun: jobRerunCommand(input.run.id, job.id),
    });
  }

  const timing = input.shards.flatMap((report) => report.timing).filter((record) => record.over);
  const visualNew = input.shards.flatMap((report) => report.visualNew);
  const shards = shardDurations(input.jobs, input.shards);
  const overLimit = shardsFailingLimit(shards, input.run.event, isAdvisory);
  return {
    version: 2,
    run: input.run,
    verdict: jobs.some((job) => !job.advisory) || overLimit.length > 0 ? "fail" : "pass",
    jobs,
    tests,
    timingOverBudget: timing,
    visualNew,
    shards,
    shardsFailingLimit: overLimit.map((shard) => shard.name),
    noE2eShards: input.noE2eShards ?? false,
  };
}

function cell(text: string): string {
  return text.replaceAll("|", "\\|").replaceAll("\n", " ");
}

/** The report as the Markdown job summary of the gate. */
export function reportMarkdown(report: CiReport): string {
  const out: string[] = [];
  const blocking = report.jobs.filter((job) => !job.advisory);
  const overLimit = report.shards.filter((shard) => report.shardsFailingLimit.includes(shard.name));
  const failures = [
    ...(blocking.length > 0 ? [`${blocking.length} job${blocking.length === 1 ? "" : "s"}`] : []),
    ...(overLimit.length > 0 ? [`${overLimit.length} shard(s) over the time limit`] : []),
  ];
  out.push(
    report.verdict === "pass" ? `## CI gate: pass` : `## CI gate: fail (${failures.join(", ")})`,
  );
  out.push(
    "",
    `Run ${report.run.id} on \`${report.run.ref}\` (${
      report.run.sha.slice(0, 7)
    }, ${report.run.event}). Machine-readable: artifact \`ci-failures\` (\`failures.json\`).`,
  );
  if (report.noE2eShards) out.push("", "No e2e shard selected for these paths.");
  for (const shard of overLimit) out.push("", `**${shardLimitMessage(shard)}**`);
  if (report.jobs.length > 0) {
    out.push(
      "",
      "### Jobs",
      "",
      "| Job | Result | Failed step | First error | Rerun |",
      "| - | - | - | - | - |",
    );
    for (const job of report.jobs) {
      out.push(
        `| [${cell(job.name)}](${job.url})${
          job.advisory ? " (advisory)" : ""
        } | ${job.conclusion} | ${cell(job.failedStep ?? "")} | ${
          cell(job.errorLines[0] ?? "")
        } | \`${job.rerun}\` |`,
      );
    }
  }
  const section = (title: string, kinds: ReportedTest["kind"][]) => {
    const tests = report.tests.filter((test) => kinds.includes(test.kind));
    if (tests.length === 0) return;
    out.push(
      "",
      `### ${title}`,
      "",
      "| Shard | Test | Where | Error | Rerun |",
      "| - | - | - | - | - |",
    );
    for (const test of tests) {
      const where = test.file === ""
        ? ""
        : `${test.file}${test.line === null ? "" : `:${test.line}`}`;
      out.push(
        `| ${test.shard} | ${cell(test.name)}${test.kind === "cut-off" ? " (cut off)" : ""} | ${
          cell(where)
        } | ${cell(firstFailureLine(test.message).slice(0, 200))} | \`${cell(test.rerun)}\` |`,
      );
    }
  };
  section("Failed tests", ["failed", "cut-off"]);
  section("Flaky (failed, then passed on the isolated retry)", ["flaky"]);
  section("Quarantined failures (apps/sandbox/e2e/quarantine.json)", ["quarantined"]);
  if (report.timingOverBudget.length > 0) {
    out.push(
      "",
      "### Timing budgets over their limit (report only on pull requests)",
      "",
      "| Shard | Budget | Measured | Limit |",
      "| - | - | - | - |",
    );
    for (const record of report.timingOverBudget) {
      out.push(
        `| ${record.shard ?? ""} | ${cell(record.name)} | ${Math.round(record.measuredMs)} ms | ${
          Math.round(record.limitMs)
        } ms |`,
      );
    }
  }
  out.push(...shardDurationsMarkdown(report.shards, report.run.event));
  if (report.visualNew.length > 0) {
    out.push(
      "",
      `### New visual cases (${report.visualNew.length}, repeatable, no baseline yet)`,
      "",
      `Accept them with the \`Accept visual baselines\` workflow: \`gh workflow run visual-accept.yml --ref ${report.run.ref} -f run_id=${report.run.id}\`.`,
      "",
      report.visualNew.map((record) => `\`${record.key}/${record.case}\``).join(", "),
    );
  }
  return `${out.join("\n")}\n`;
}

/** A workflow command's message, escaped. */
function escapeData(text: string): string {
  return text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

/** A workflow command's property value, escaped. */
function escapeProperty(text: string): string {
  return escapeData(text).replaceAll(":", "%3A").replaceAll(",", "%2C");
}

/** At most `limit` GitHub error annotations (`::error ...`) pointing at the blocking problems. */
export function annotations(report: CiReport, limit = 10): string[] {
  const lines: string[] = [];
  const failedTests = report.tests.filter((test) =>
    test.kind === "failed" || test.kind === "cut-off"
  );
  for (const test of failedTests) {
    const properties = test.file === "" ? [] : [`file=${test.file}`, `line=${test.line ?? 1}`];
    properties.push(`title=${escapeProperty(`${test.shard}: ${test.name}`)}`);
    const message = firstFailureLine(test.message).slice(0, 300);
    lines.push(`::error ${properties.join(",")}::${escapeData(message)}`);
  }
  for (const shard of report.shards.filter((s) => report.shardsFailingLimit.includes(s.name))) {
    lines.push(
      `::error title=${escapeProperty(`TAE9725 ${shard.name}`)}::${
        escapeData(shardLimitMessage(shard))
      }`,
    );
  }
  const failedJobs = report.jobs.filter((job) => !job.advisory && shardOfJob(job.name) === null);
  for (const job of failedJobs) {
    const message = `${job.conclusion}: ${job.errorLines[0] ?? job.failedStep ?? ""}`;
    lines.push(`::error title=${escapeProperty(job.name)}::${escapeData(message)}`);
  }
  return lines.slice(0, limit);
}
