/**
 * The nightly Timing History (QA-27, M24 §9): appending a Night, the 90-night cap, medians, the
 * drift rule with its 10-night minimum, TAE9727 without a previous history, and the Markdown.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  appendNight,
  DRIFT_FACTOR,
  formatHistory,
  historyMarkdown,
  historyRows,
  MAX_NIGHTS,
  median,
  type Night,
  nightFrom,
  parseHistory,
  previousHistory,
} from "./timing_history.ts";

function night(index: number, firstPlayableMs: number, extra: Partial<Night> = {}): Night {
  return {
    date: `2026-12-${String((index % 28) + 1).padStart(2, "0")}`,
    runId: String(1000 + index),
    sha: `sha${index}`,
    timings: { "PERF-03 first playable Frame": firstPlayableMs },
    shards: { "visual-1": 5 },
    benchmarks: { "ecs/query": 1.2 },
    ...extra,
  };
}

Deno.test("nightFrom takes the largest timing per name, shard minutes and benchmark ratios", () => {
  const built = nightFrom({
    date: "2026-12-10",
    runId: "42",
    sha: "abc",
    timing: [
      { name: "a", measuredMs: 100, limitMs: 200, over: false, shard: "x" },
      { name: "a", measuredMs: 150, limitMs: 200, over: false, shard: "y" },
      { name: "b", measuredMs: Number.NaN, limitMs: 200, over: true, shard: "x" },
    ],
    shards: [{ name: "rest", jobMinutes: 6.5, e2eSeconds: 300, overLimit: false }],
    benchmarks: { "ecs/query": 1.25 },
  });
  assertEquals(built, {
    date: "2026-12-10",
    runId: "42",
    sha: "abc",
    timings: { a: 150 },
    shards: { rest: 6.5 },
    benchmarks: { "ecs/query": 1.25 },
  });
  assertEquals(nightFrom({ ...built, timing: [], shards: [], benchmarks: null }).benchmarks, {});
});

Deno.test("appendNight appends and keeps the last 90 Nights; the file round-trips", () => {
  assertEquals(MAX_NIGHTS, 90);
  let history: Night[] = [];
  for (let i = 0; i < 95; i++) history = appendNight(history, night(i, 1000));
  assertEquals(history.length, 90);
  assertEquals(history[0].runId, "1005");
  assertEquals(history[89].runId, "1094");
  assertEquals(parseHistory(formatHistory(history)), history);
});

Deno.test("TAE9727: no previous history starts a new one with a warning", () => {
  const fresh = previousHistory(null);
  assertEquals(fresh.history, []);
  assertStringIncludes(fresh.warning ?? "", "TAE9727");
  const kept = previousHistory(formatHistory([night(1, 900)]));
  assertEquals(kept.warning, null);
  assertEquals(kept.history.length, 1);
});

Deno.test("median of odd and even counts", () => {
  assertEquals(median([3, 1, 2]), 2);
  assertEquals(median([4, 1, 3, 2]), 2.5);
  assert(Number.isNaN(median([])));
});

Deno.test("drift: the 7-night median over the 30-night median × 1.15, with at least 10 Nights", () => {
  assertEquals(DRIFT_FACTOR, 1.15);
  // 23 steady Nights at 1000 ms, then 7 slow ones at 1300 ms: 7-night median 1300, 30-night 1000.
  const history = [
    ...Array.from({ length: 23 }, (_, i) => night(i, 1000)),
    ...Array.from({ length: 7 }, (_, i) => night(23 + i, 1300)),
  ];
  const rows = historyRows(history);
  assertEquals(rows[0], {
    kind: "timing",
    name: "PERF-03 first playable Frame",
    last: 1300,
    median7: 1300,
    median30: 1000,
    nights30: 30,
    drift: true,
  });
  assert(rows.slice(1).every((row) => !row.drift), "steady values do not drift");

  // Nine Nights: too few to flag, however steep.
  const short = [
    ...Array.from({ length: 2 }, (_, i) => night(i, 1000)),
    ...Array.from({ length: 7 }, (_, i) => night(2 + i, 2000)),
  ];
  assertEquals(historyRows(short).find((row) => row.kind === "timing")?.drift, false);

  // Within 15 %: no drift.
  const mild = [
    ...Array.from({ length: 23 }, (_, i) => night(i, 1000)),
    ...Array.from({ length: 7 }, (_, i) => night(23 + i, 1100)),
  ];
  assertEquals(historyRows(mild).find((row) => row.kind === "timing")?.drift, false);
});

Deno.test("the Markdown lists drifting values first", () => {
  const history = [
    ...Array.from({ length: 23 }, (_, i) => night(i, 1000)),
    ...Array.from({ length: 7 }, (_, i) => night(23 + i, 1300)),
  ];
  const markdown = historyMarkdown(history);
  assertStringIncludes(markdown, "## Timing History");
  assertStringIncludes(markdown, "30 Night(s)");
  const lines = markdown.split("\n").filter((line) =>
    line.startsWith("| timing:") ||
    line.startsWith("| shard:") || line.startsWith("| benchmark:")
  );
  assertEquals(
    lines[0],
    "| timing: PERF-03 first playable Frame | 1300 ms | 1300 ms | 1000 ms | 30 | drift |",
  );
  assertEquals(lines.length, 3);
  assertStringIncludes(markdown, "| shard: visual-1 | 5.00 min | 5.00 min | 5.00 min | 30 |  |");
  assertStringIncludes(markdown, "| benchmark: ecs/query | 1.200 | 1.200 | 1.200 | 30 |  |");
});
