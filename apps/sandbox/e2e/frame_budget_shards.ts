/**
 * The split of the frame budget cases over the `frame-budget-*` CI shards (PERF-20, M24 §7.2):
 * balanced by each case's measured CI seconds in `shard_weights.json` (section `frameBudget`), not
 * by count. Not a test file.
 *
 * @module
 */

import type { FrameBudgetCase } from "./frame_budget_cases.ts";
import { caseWeight, weightedShard } from "./shard_weights.ts";
import type { VisualShard } from "./visual_runner.ts";

/**
 * The key of a case in `shard_weights.json`: `<level>@<quality>`, `demo:<level>@<quality>` for a
 * demo case (M23 §3.1), or `remotePlayers`.
 */
export function frameBudgetWeightKey(item: FrameBudgetCase): string {
  if (item.kind === "remotePlayers") return "remotePlayers";
  const app = item.app === "demo" ? "demo:" : "";
  return `${app}${item.level}@${item.quality}`;
}

/** The cases of one frame budget shard in case order; every case without a shard. */
export function frameBudgetShardCases<T extends FrameBudgetCase>(
  cases: readonly T[],
  shard: VisualShard | null,
): T[] {
  if (shard === null) return [...cases];
  return weightedShard(
    cases,
    (item) => caseWeight("frameBudget", frameBudgetWeightKey(item)),
    shard.index,
    shard.count,
  );
}
