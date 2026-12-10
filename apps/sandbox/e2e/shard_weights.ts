/**
 * Shard weights (PERF-20, M24 §7.2): the measured CI seconds of every QA-04 visual case and every
 * frame budget case, read from `shard_weights.json`, and the splitter that spreads weighted units
 * over the shards of one count. The weights are written by hand from a CI run's `visual timing`
 * log lines and JUnit step times (TUNED); a case without a weight gets its section's fallback, so
 * a new case still runs, just unbalanced, and `e2e_shards_test.ts` asks for its weight. Not a test
 * file.
 *
 * @module
 */

import weightsFile from "./shard_weights.json" with { type: "json" };

/** The sections of `shard_weights.json`: one per sharded e2e file. */
export type ShardWeightSection = "visual" | "frameBudget";

/** `shard_weights.json`. */
export interface ShardWeights {
  readonly version: 1;
  /** Where the numbers come from (a CI run). */
  readonly source: string;
  /** The weight of a case missing from its section. */
  readonly fallbackSeconds: Readonly<Record<ShardWeightSection, number>>;
  /** QA-04 case id → CI seconds (open, step, captures and readability capture). */
  readonly visual: Readonly<Record<string, number>>;
  /** Frame budget case key ({@link frameBudgetWeightKey}) → CI seconds. */
  readonly frameBudget: Readonly<Record<string, number>>;
}

/** The checked-in weights. */
export const SHARD_WEIGHTS: ShardWeights = weightsFile as ShardWeights;

/** The CI seconds of one case: its measured weight, else the section's fallback. */
export function caseWeight(
  section: ShardWeightSection,
  key: string,
  weights: ShardWeights = SHARD_WEIGHTS,
): number {
  return weights[section][key] ?? weights.fallbackSeconds[section];
}

/** Whether `key` has a measured weight in `section`. */
export function hasCaseWeight(
  section: ShardWeightSection,
  key: string,
  weights: ShardWeights = SHARD_WEIGHTS,
): boolean {
  return weights[section][key] !== undefined;
}

/** Items that must run in one shard, and what they cost together. */
export interface WeightedUnit<T> {
  readonly items: readonly T[];
  readonly seconds: number;
}

/**
 * Spreads `units` over `count` shards: from the most to the least expensive (ties keep their
 * order), each into the shard with the smallest total so far (ties: the lower index). Returns the
 * items of each shard; the shards partition the items, and the result is the same on every call.
 */
export function balanceByWeight<T>(units: readonly WeightedUnit<T>[], count: number): T[][] {
  const shards = Array.from({ length: count }, () => ({ items: [] as T[], seconds: 0 }));
  const order = units.map((unit, index) => ({ unit, index }))
    .sort((a, b) => b.unit.seconds - a.unit.seconds || a.index - b.index);
  for (const { unit } of order) {
    let best = shards[0];
    for (const shard of shards) if (shard.seconds < best.seconds) best = shard;
    best.items.push(...unit.items);
    best.seconds += unit.seconds;
  }
  return shards.map((shard) => shard.items);
}

/**
 * The items of shard `index` (1-based) of `count`, in their original order: {@link balanceByWeight}
 * over one unit per item.
 */
export function weightedShard<T>(
  items: readonly T[],
  weightOf: (item: T) => number,
  index: number,
  count: number,
): T[] {
  const units = items.map((item) => ({ items: [item], seconds: weightOf(item) }));
  const chosen = new Set(balanceByWeight(units, count)[index - 1]);
  return items.filter((item) => chosen.has(item));
}
