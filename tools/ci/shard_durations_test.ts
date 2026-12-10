/**
 * Shard durations (PERF-20, M24 §7.1) over a stubbed job list: minutes per e2e job, the e2e
 * seconds of its result, the 8-minute target (TAE9725, a warning on every event since ADR 0136)
 * and the summary.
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
import { SHARD_LIMIT_MINUTES, shardDurations, shardDurationsMarkdown } from "./shard_durations.ts";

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
  job(5, "E2E (trial-look-glade-high)", 9),
  job(6, "E2E (music)", null, "skipped"),
];

const SHARDS = [
  { shard: "frame-budget-2", result: result("frame-budget-2", 471_400), timing: [], visualNew: [] },
  { shard: "rest", result: null, timing: [], visualNew: [] },
];

Deno.test("shardDurations: e2e jobs that ran, longest first, with their e2e seconds", () => {
  assertEquals(SHARD_LIMIT_MINUTES, 8);
  assertEquals(shardDurations(JOBS, SHARDS), [
    { name: "trial-look-glade-high", jobMinutes: 9, e2eSeconds: null, overLimit: true },
    { name: "frame-budget-2", jobMinutes: 8.3, e2eSeconds: 471, overLimit: true },
    { name: "rest", jobMinutes: 6.25, e2eSeconds: null, overLimit: false },
    { name: "visual-1", jobMinutes: 5.5, e2eSeconds: null, overLimit: false },
  ]);
});

Deno.test("the summary lists shards over 6 minutes and over the limit", () => {
  const lines = shardDurationsMarkdown(shardDurations(JOBS, SHARDS)).join("\n");
  assertStringIncludes(lines, "### Shard durations");
  assertStringIncludes(lines, "TAE9725 warning, never failing (ADR 0136)");
  assertStringIncludes(lines, "| frame-budget-2 | 8.3 min | 471 s | yes |");
  assertStringIncludes(lines, "| rest | 6.3 min |  |  |");
  assert(!lines.includes("visual-1"), "5.5 minutes is not listed");
  assertEquals(shardDurationsMarkdown([]), []);
});

function input(event: string): CiReportInput {
  return {
    run: { id: "7", url: "https://example.test/run/7", sha: "abcdef1", ref: "main", event },
    jobs: JOBS,
    shards: SHARDS,
    logs: [],
    advisory: ["E2E (trial-"],
  };
}

Deno.test("ADR 0136 CI report version 3: a shard over the limit never fails, on any event", () => {
  for (const event of ["pull_request", "push", "schedule", "workflow_dispatch"]) {
    const report = buildCiReport(input(event));
    assertEquals(report.version, 3);
    assertEquals(report.verdict, "pass", event);
    assertEquals(report.shards.length, 4);
    assert(!("shardsFailingLimit" in report), "version 3 has no shardsFailingLimit");
    const markdown = reportMarkdown(report);
    assertStringIncludes(markdown, "## CI gate: pass");
    assertStringIncludes(markdown, "| frame-budget-2 | 8.3 min | 471 s | yes |");
    const lines = annotations(report);
    assert(
      lines.some((line) => line.startsWith("::warning title=TAE9725 frame-budget-2::")),
      lines.join("\n"),
    );
    assert(!lines.some((line) => line.startsWith("::error")), lines.join("\n"));
  }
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
