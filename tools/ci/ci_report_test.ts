/**
 * The CI Failure Report (ADR 0130): the verdict, advisory jobs, tests from shard results and from
 * the log of a shard that timed out, the summary and the annotations.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  annotations,
  buildCiReport,
  type CiJob,
  type CiReportInput,
  cleanLogLine,
  errorLinesFromLog,
  reportMarkdown,
  shardOfJob,
  testRerunCommand,
  testsFromLog,
} from "./ci_report.ts";
import type { E2eResult } from "./e2e_result.ts";

const RUN = {
  id: "42",
  url: "https://example.test/run/42",
  sha: "abcdef1234",
  ref: "feat/x",
  event: "pull_request",
};

function job(
  id: number,
  name: string,
  conclusion: string,
  failedStep: string | null = null,
): CiJob {
  return { id, name, conclusion, url: `https://example.test/job/${id}`, failedStep };
}

function result(overrides: Partial<E2eResult> = {}): E2eResult {
  return {
    version: 1,
    shard: "rooms",
    exitCode: 1,
    elapsedMs: 1000,
    failed: [],
    flaky: [],
    quarantined: [],
    retrySkipped: null,
    runError: null,
    ...overrides,
  };
}

const TIMED_OUT_LOG = [
  "2026-12-09T10:00:00.0000000Z running 3 tests from ./apps/sandbox/e2e/look_targets.e2e.ts",
  "2026-12-09T10:00:01.0000000Z lookMeadow warm-up ... \u001b[32mok\u001b[0m (40s)",
  "2026-12-09T10:00:02.0000000Z lookMeadow qualities ... \u001b[31mFAILED\u001b[0m (90s)",
  "2026-12-09T10:00:03.0000000Z lookMeadow render nodes ...",
  "2026-12-09T10:09:59.0000000Z ##[error]The job running on runner has exceeded the maximum execution time of 10 minutes.",
];

function input(overrides: Partial<CiReportInput> = {}): CiReportInput {
  return {
    run: RUN,
    jobs: [
      job(1, "Deno (TypeScript)", "success"),
      job(2, "E2E (rooms)", "failure", "deno task e2e"),
      job(3, "E2E (look-meadow)", "cancelled"),
      job(4, "Benchmarks (calibrated)", "failure", "deno task bench:check"),
      job(5, "E2E (visual-1)", "success"),
    ],
    shards: [
      {
        shard: "rooms",
        result: result({
          failed: [{
            file: "apps/sandbox/e2e/rooms.e2e.ts",
            name: "resume > same seat",
            line: 12,
            message: "Error: seat lost\n  at x",
          }],
          flaky: [{
            file: "apps/sandbox/e2e/rooms.e2e.ts",
            name: "jitter",
            line: 40,
            message: "Error: late",
          }],
        }),
        timing: [
          { name: "resume", measuredMs: 7000, limitMs: 5000, over: true, shard: "rooms" },
          { name: "join", measuredMs: 100, limitMs: 5000, over: false, shard: "rooms" },
        ],
        visualNew: [],
      },
      {
        shard: "visual-1",
        result: result({ shard: "visual-1", exitCode: 0 }),
        timing: [],
        visualNew: [{
          case: "look-meadow-high",
          key: "webgl2-swiftshader-linux",
          shard: "visual-1",
        }],
      },
    ],
    logs: [
      { jobId: 3, lines: TIMED_OUT_LOG },
      {
        jobId: 4,
        lines: ["2026-12-09T10:00:00Z error: TAE9717 ecs/query 14 % over its Calibrated Ratio"],
      },
    ],
    advisory: ["Benchmarks (calibrated)"],
    ...overrides,
  };
}

Deno.test("shardOfJob and cleanLogLine", () => {
  assertEquals(shardOfJob("E2E (visual-3)"), "visual-3");
  assertEquals(shardOfJob("Deno (TypeScript)"), null);
  assertEquals(cleanLogLine("2026-12-09T10:00:00.1234567Z \u001b[31mFAILED\u001b[0m"), "FAILED");
});

Deno.test("testsFromLog finds FAILED tests and the one cut off by the timeout", () => {
  assertEquals(testsFromLog(TIMED_OUT_LOG), {
    failed: ["lookMeadow qualities"],
    running: "lookMeadow render nodes",
  });
});

Deno.test("errorLinesFromLog keeps distinct error lines", () => {
  const lines = errorLinesFromLog([
    "2026-12-09T10:00:00Z error: lint failed",
    "2026-12-09T10:00:00Z error: lint failed",
    "2026-12-09T10:00:01Z all good",
    "2026-12-09T10:00:02Z ##[error]Process completed with exit code 1.",
  ]);
  assertEquals(lines, ["error: lint failed", "Process completed with exit code 1."]);
});

Deno.test("buildCiReport: blocking jobs fail the verdict, advisory jobs do not", () => {
  const report = buildCiReport(input());
  assertEquals(report.verdict, "fail");
  assertEquals(report.jobs.map((entry) => [entry.name, entry.advisory]), [
    ["E2E (rooms)", false],
    ["E2E (look-meadow)", false],
    ["Benchmarks (calibrated)", true],
  ]);
  assertEquals(report.jobs[2].errorLines, [
    "error: TAE9717 ecs/query 14 % over its Calibrated Ratio",
  ]);
  const advisoryOnly = buildCiReport(input({
    jobs: [job(4, "Benchmarks (calibrated)", "failure")],
  }));
  assertEquals(advisoryOnly.verdict, "pass");
});

Deno.test("buildCiReport lists tests from results and from the log of a shard without one", () => {
  const report = buildCiReport(input());
  assertEquals(
    report.tests.map((test) => [test.shard, test.kind, test.name]),
    [
      ["rooms", "failed", "resume > same seat"],
      ["rooms", "flaky", "jitter"],
      ["look-meadow", "failed", "lookMeadow qualities"],
      ["look-meadow", "cut-off", "lookMeadow render nodes"],
    ],
  );
  assertEquals(report.tests[0].rerun, testRerunCommand("feat/x", "rooms", "resume"));
  assertEquals(report.timingOverBudget.map((record) => record.name), ["resume"]);
  assertEquals(report.visualNew.map((record) => record.case), ["look-meadow-high"]);
});

Deno.test("testRerunCommand dispatches one shard with an exact, quoted filter", () => {
  assertEquals(
    testRerunCommand("feat/x", "rooms", "it's (a) test"),
    `gh workflow run ci.yml --ref 'feat/x' -f shards='rooms' -f filter='/^it'"'"'s \\(a\\) test$/'`,
  );
});

Deno.test("the summary names every section, the annotations only blocking problems", () => {
  const report = buildCiReport(input());
  const markdown = reportMarkdown(report);
  for (
    const text of [
      "## CI gate: fail (2 jobs)",
      "### Failed tests",
      "lookMeadow render nodes (cut off)",
      "### Flaky",
      "### Timing budgets over their limit",
      "| rooms | resume | 7000 ms | 5000 ms |",
      "### New visual cases (1, repeatable, no baseline yet)",
      "gh workflow run visual-accept.yml --ref feat/x -f run_id=42",
      "Benchmarks (calibrated)](https://example.test/job/4) (advisory)",
    ]
  ) {
    assertStringIncludes(markdown, text);
  }
  const lines = annotations(report);
  assertEquals(lines.length, 3);
  assert(
    lines[0].startsWith(
      "::error file=apps/sandbox/e2e/rooms.e2e.ts,line=12,title=rooms%3A resume > same seat::",
    ),
  );
  assert(lines.every((line) => !line.includes("Benchmarks")));
});
