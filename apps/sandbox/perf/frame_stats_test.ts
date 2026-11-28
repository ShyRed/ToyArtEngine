/**
 * Frame-time statistics of `deno task probe:fps` (M03 contract §16.1 exit criterion 5): Frame-time
 * statistics and the pass rule (mean ≥ 58 fps and p95 ≤ 18.5 ms).
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { frameStats, meetsCriterion, percentile } from "./frame_stats.ts";

Deno.test("percentiles use the nearest rank", () => {
  const sorted = Array.from({ length: 100 }, (_, i) => i + 1);
  assertEquals(percentile(sorted, 0.5), 50);
  assertEquals(percentile(sorted, 0.95), 95);
  assertEquals(percentile(sorted, 0.99), 99);
  assertEquals(percentile([], 0.5), NaN);
});

Deno.test("a steady 60 Hz run passes, one with slow p95 Frames fails", () => {
  const steady = frameStats(Array.from({ length: 600 }, () => 1000 / 60));
  assertAlmostEquals(steady.meanFps, 60, 1e-9);
  assertEquals(meetsCriterion(steady), true);
  const hitches = Array.from({ length: 600 }, (_, i) => (i % 10 === 0 ? 25 : 15));
  const stats = frameStats(hitches);
  assertEquals(stats.p95Ms, 25);
  assertEquals(meetsCriterion(stats), false);
});

Deno.test("a mean below 58 fps fails even with a good p95", () => {
  assertEquals(meetsCriterion({ meanFps: 57.9, p95Ms: 17 }), false);
  assertEquals(meetsCriterion({ meanFps: 58, p95Ms: 18.5 }), true);
});
