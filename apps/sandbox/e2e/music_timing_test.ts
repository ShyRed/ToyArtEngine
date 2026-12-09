/**
 * The pure checks of `music.e2e.ts` (`music_timing.ts`): quantiles, the beat timing statistic with
 * gaps and duplicates, the beats held up by main-thread stalls, the bars a layer change may enter
 * on around stalls, and the bar offsets of layer changes.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  allowedChangeBars,
  beatTimingStats,
  type ChangeRecord,
  layerChangeOffsets,
  median,
  newChanges,
  quantile,
  splitStalledBeats,
  STALL_RELEASE_SLACK_MS,
} from "./music_timing.ts";

Deno.test("median and nearest-rank quantiles", () => {
  assertEquals(median([1, 2, 3]), 2);
  assertEquals(median([1, 2, 3, 4]), 2.5);
  const values = Array.from({ length: 100 }, (_, i) => i + 1);
  assertEquals(quantile(values, 0.95), 95);
  assertEquals(quantile(values, 1), 100);
  assertEquals(Number.isNaN(quantile([], 0.5)), true);
});

Deno.test("beatTimingStats: lateness statistics and breaks in the beat sequence", () => {
  const log = [0, 1, 2, 2, 4].map((beat, i) => ({
    beat,
    expectedPerfMs: 1000 + beat * 500,
    firedPerfMs: 1000 + beat * 500 + [1, 2, -1, 3, 8][i],
  }));
  const stats = beatTimingStats(log);
  assertEquals(stats.count, 5);
  assertEquals(stats.breaks, [{ after: 2, next: 2 }, { after: 2, next: 4 }]);
  assertEquals([stats.medianMs, stats.p95Ms, stats.maxMs, stats.minMs], [2, 8, 8, -1]);
});

Deno.test("splitStalledBeats: only late beats due inside a stall and released by it", () => {
  const beat = (n: number, expected: number, fired: number) => ({
    beat: n,
    expectedPerfMs: expected,
    firedPerfMs: fired,
  });
  const log = [
    beat(0, 1000, 1000.4), // on time, no stall
    beat(1, 1500, 1590), // due in the 1490..1589 stall, fired 1 ms after it ended
    beat(2, 2000, 2012), // late with no stall around it: the dispatcher's own lateness
    beat(3, 2500, 2530), // due in the 2495..2520 stall but fired 10 ms after it ended
    beat(4, 3000, 2999.8), // early, inside a stall: not late, judged
    beat(5, 3500, 3540 + STALL_RELEASE_SLACK_MS), // fired exactly at the slack
    beat(6, 4000, 4010), // the stall ended before the beat was due
  ];
  const stalls = [[1490, 1589], [2495, 2520], [2990, 3010], [3490, 3540], [3980, 3999]] as const;
  const { judged, stalled } = splitStalledBeats(log, stalls);
  assertEquals(judged.map((entry) => entry.beat), [0, 2, 3, 4, 6]);
  assertEquals(stalled, [
    { beat: 1, lateMs: 90, stallMs: 99 },
    { beat: 5, lateMs: 40 + STALL_RELEASE_SLACK_MS, stallMs: 50 },
  ]);
  assertEquals(splitStalledBeats(log, []).judged.length, log.length, "no stall, nothing left out");
});

Deno.test("newChanges and layerChangeOffsets", () => {
  const change = (name: string, on: boolean, bar: number): ChangeRecord => ({
    kind: "layer",
    name,
    on,
    bar,
    atS: bar * 2,
    barTimeS: bar * 2,
  });
  const before = [change("base", true, 0)];
  const after = [...before, change("melody", true, 6), change("rhythm", true, 5), {
    ...change("B", true, 7),
    kind: "section" as const,
  }, change("world", true, 6)];
  const fresh = newChanges(before, after);
  assertEquals(fresh.length, 4);
  assertEquals(layerChangeOffsets(fresh, ["base", "rhythm", "melody"], 4), [
    "rhythm on +1",
    "melody on +2",
  ]);
});

Deno.test("allowedChangeBars: the next bar, one more per boundary a stall swallowed", () => {
  const barStartS = (bar: number) => 2 * bar; // 2 s bars
  assertEquals(allowedChangeBars(3, barStartS, []), [4], "no stall: the bar after the step");
  assertEquals(
    allowedChangeBars(3, barStartS, [[7.9, 7.99], [8.01, 8.4]]),
    [4],
    "stalls next to the boundary do not swallow it",
  );
  assertEquals(allowedChangeBars(3, barStartS, [[7.5, 9]]), [4, 5], "a stall across bar 4's start");
  assertEquals(
    allowedChangeBars(3, barStartS, [[7.5, 10.5]]),
    [4, 5, 6],
    "a stall across two boundaries",
  );
  assertEquals(allowedChangeBars(3, barStartS, [[7.5, 8]]), [4, 5], "the boundary at its end");
});
