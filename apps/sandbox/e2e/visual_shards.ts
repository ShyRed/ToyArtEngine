/**
 * The cases of one CI visual shard (`TOYART_VISUAL_SHARD=<index>/<count>`, M21 contract §17.2),
 * balanced by each case's measured CI seconds, not by count (PERF-20, M24 §7.2): a glade case at
 * `ultra` takes ten times as long as a reference case at `low`, so a round robin over the
 * manifest put several of the slow ones in one job and ran it past its time limit.
 *
 * The weights live in `shard_weights.json` (section `visual`, case id → seconds of open, step,
 * captures and readability capture), written by hand from a CI run's `visual timing` log lines; a
 * case without one gets the section's fallback. A series (its pairwise "no pop" rule needs every
 * case) is one unit, so it stays in one shard. The placement is deterministic. Not a test file.
 *
 * @module
 */

import type { VisualCase } from "../../../tools/visual/visual_manifest.ts";
import { balanceByWeight, caseWeight, type WeightedUnit } from "./shard_weights.ts";
import type { VisualShard } from "./visual_runner.ts";

/** Measured CI seconds of one case (`shard_weights.json`, else the visual fallback). */
export function estimatedCaseSeconds(visualCase: VisualCase): number {
  return caseWeight("visual", visualCase.id);
}

/**
 * The cases of one visual shard, in manifest order. Units (a case, or a whole series) go from the
 * most to the least expensive into the shard with the smallest total so far (`balanceByWeight`).
 * The shards of one count partition the cases; `null` returns every case.
 */
export function shardVisualCases(
  cases: readonly VisualCase[],
  shard: VisualShard | null,
): VisualCase[] {
  if (shard === null) return [...cases];
  const chosen = new Set(balanceByWeight(visualUnits(cases), shard.count)[shard.index - 1]);
  return cases.filter((item) => chosen.has(item));
}

/**
 * Whether this shard runs the QA-24 fake-queue test: unsharded, or the last visual shard. The
 * splitter fills the first shard with the most expensive case (`look-glade-ultra`, alone over
 * eight minutes in run 48551141377), so the extra test goes to the end instead.
 */
export function runsFakeQueueTest(shard: VisualShard | null): boolean {
  return shard === null || shard.index === shard.count;
}

/** Estimated CI seconds of every shard of `count` (for tuning the shard count and the weights). */
export function estimatedShardSeconds(cases: readonly VisualCase[], count: number): number[] {
  return balanceByWeight(visualUnits(cases), count).map((shardCases) =>
    Math.round(shardCases.reduce((sum, item) => sum + estimatedCaseSeconds(item), 0))
  );
}

/** The cases as shard units in manifest order: a case, or a series where its first case is. */
function visualUnits(cases: readonly VisualCase[]): WeightedUnit<VisualCase>[] {
  const groups: VisualCase[][] = [];
  const seriesGroups = new Map<string, VisualCase[]>();
  for (const item of cases) {
    if (item.series === undefined) {
      groups.push([item]);
      continue;
    }
    const group = seriesGroups.get(item.series);
    if (group !== undefined) {
      group.push(item);
      continue;
    }
    const created = [item];
    seriesGroups.set(item.series, created);
    groups.push(created);
  }
  return groups.map((group) => ({
    items: group,
    seconds: group.reduce((sum, item) => sum + estimatedCaseSeconds(item), 0),
  }));
}
