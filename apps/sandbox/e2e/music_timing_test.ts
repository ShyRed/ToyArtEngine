/**
 * The pure checks of `music.e2e.ts` (`music_timing.ts`): quantiles, the beat timing statistic with
 * gaps and duplicates, and the bar offsets of layer changes.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  beatTimingStats,
  type ChangeRecord,
  layerChangeOffsets,
  median,
  newChanges,
  quantile,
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
