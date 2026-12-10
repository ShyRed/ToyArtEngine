/**
 * Shard durations (PERF-20, M24 §7.1) over a stubbed job list: minutes per e2e job, the e2e
 * seconds of its result, the 8-minute limit (TAE9725 fails only the nightly gate) and the summary.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  annotations,
  buildCiReport,
  type CiJob,
  type CiReportInput,
  reportMarkdown,
} from "./ci_report.ts";
import type { E2eResult } from "./e2e_result.ts";
import {
  SHARD_LIMIT_MINUTES,
  shardDurations,
  shardDurationsMarkdown,
  shardsFailingLimit,
} from "./shard_durations.ts";

function job(id: number, name: string, minutes: number | null, conclusion = "success"): CiJob {
  const start = Date.parse("2026-12-10T02:00:00Z");
  return {
    id,
    name,
    conclusion,
    url: `https://example.test/job/${id}`,
    failedStep: null,
    startedAt: minutes === null ? null : new Date(start).toISOString(),
    completedAt: minutes === null ? null : new Date(start + minutes * 60_000).toISOString(),
  };
}

function result(shard: string, elapsedMs: number): E2eResult {
  return {
    version: 1,
    shard,
    exitCode: 0,
    elapsedMs,
    failed: [],
    flaky: [],
    quarantined: [],
    retrySkipped: null,
    runError: null,
  };
}

const JOBS: CiJob[] = [
  job(1, "Deno (TypeScript)", 9),
  job(2, "E2E (visual-1)", 5.5),
  job(3, "E2E (frame-budget-2)", 8.3),
  job(4, "E2E (rest)", 6.25),
  job(5, "E2E (llvmpipe-look-glade-high)", 9),
  job(6, "E2E (music)", null, "skipped"),
];

const SHARDS = [
  { shard: "frame-budget-2", result: result("frame-budget-2", 471_400), timing: [], visualNew: [] },
  { shard: "rest", result: null, timing: [], visualNew: [] },
];

Deno.test("shardDurations: e2e jobs that ran, longest first, with their e2e seconds", () => {
  assertEquals(SHARD_LIMIT_MINUTES, 8);
  assertEquals(shardDurations(JOBS, SHARDS), [
    { name: "llvmpipe-look-glade-high", jobMinutes: 9, e2eSeconds: null, overLimit: true },
    { name: "frame-budget-2", jobMinutes: 8.3, e2eSeconds: 471, overLimit: true },
    { name: "rest", jobMinutes: 6.25, e2eSeconds: null, overLimit: false },
    { name: "visual-1", jobMinutes: 5.5, e2eSeconds: null, overLimit: false },
  ]);
});

Deno.test("TAE9725 fails only the schedule, and never for an advisory shard", () => {
  const durations = shardDurations(JOBS, SHARDS);
  const advisory = (name: string) => name.startsWith("E2E (llvmpipe-");
  assertEquals(shardsFailingLimit(durations, "pull_request", advisory), []);
  assertEquals(shardsFailingLimit(durations, "push", advisory), []);
  assertEquals(
    shardsFailingLimit(durations, "schedule", advisory).map((shard) => shard.name),
    ["frame-budget-2"],
  );
});

Deno.test("the summary lists shards over 6 minutes and over the limit", () => {
  const lines = shardDurationsMarkdown(shardDurations(JOBS, SHARDS), "pull_request").join("\n");
  assertStringIncludes(lines, "### Shard durations");
  assertStringIncludes(lines, "| frame-budget-2 | 8.3 min | 471 s | yes |");
  assertStringIncludes(lines, "| rest | 6.3 min |  |  |");
  assert(!lines.includes("visual-1"), "5.5 minutes is not listed");
  assertEquals(shardDurationsMarkdown([], "schedule"), []);
});

function input(event: string): CiReportInput {
  return {
    run: { id: "7", url: "https://example.test/run/7", sha: "abcdef1", ref: "main", event },
    jobs: JOBS,
    shards: SHARDS,
    logs: [],
    advisory: ["E2E (llvmpipe-"],
  };
}

Deno.test("CI report version 2: shards on every event; over the limit fails only the nightly gate", () => {
  const pullRequest = buildCiReport(input("pull_request"));
  assertEquals(pullRequest.version, 2);
  assertEquals(pullRequest.verdict, "pass");
  assertEquals(pullRequest.shards.length, 4);
  assertEquals(pullRequest.shardsFailingLimit, []);
  assertStringIncludes(reportMarkdown(pullRequest), "fails only the nightly run (TAE9725)");

  const nightly = buildCiReport(input("schedule"));
  assertEquals(nightly.verdict, "fail");
  assertEquals(nightly.shardsFailingLimit, ["frame-budget-2"]);
  const markdown = reportMarkdown(nightly);
  assertStringIncludes(markdown, "## CI gate: fail (1 shard(s) over the time limit)");
  assertStringIncludes(markdown, "TAE9725 shard frame-budget-2 ran 8.3 min");
  assert(
    annotations(nightly).some((line) => line.startsWith("::error title=TAE9725 frame-budget-2::")),
  );
});

Deno.test("a run whose plan selected no e2e shard passes and says so", () => {
  const report = buildCiReport({
    ...input("pull_request"),
    jobs: [
      job(1, "Deno (TypeScript)", 3),
      job(2, "E2E (${{ matrix.shard.name }})", null, "skipped"),
    ],
    shards: [],
    noE2eShards: true,
  });
  assertEquals(report.verdict, "pass");
  assertEquals(report.noE2eShards, true);
  assertEquals(report.shards, []);
  assertStringIncludes(reportMarkdown(report), "No e2e shard selected for these paths");
});
