/**
 * The cases of one CI visual shard (`TOYART_VISUAL_SHARD=<index>/<count>`, M21 contract §17.2),
 * balanced by an estimate of what each case costs on CI's SwiftShader runner, not by count: a
 * glade case at `ultra` takes ten times as long as a reference case at `low`, so a round robin
 * over the manifest put several of the slow ones in one job and ran it past its time limit.
 *
 * The estimate is per Level and Quality (seconds of open, step and captures, read from CI logs),
 * cheaper for a case without the 1920 × 1080 readability capture, plus a cold open the first time
 * a shard opens a Level (generation, bakes and pipeline compiles behind the loading Screen; later
 * opens of the Level in the same job read the Generation Cache). The placement is deterministic.
 * Not a test file.
 *
 * @module
 */

import type { VisualCase } from "../../../tools/visual/visual_manifest.ts";
import { needsReadabilityCapture } from "./visual_cases.ts";
import type { VisualShard } from "./visual_runner.ts";

/** Estimated CI seconds of one case by Level and Quality (with the readability capture). */
export const CASE_SECONDS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  referenceDiorama: { low: 25, medium: 40, high: 60, ultra: 90 },
  referenceStorybook: { low: 25, medium: 40, high: 60, ultra: 90 },
  lookMeadow: { low: 35, medium: 50, high: 80, ultra: 110 },
  lookGlade: { low: 45, medium: 80, high: 150, ultra: 250 },
  lookVillage: { low: 40, medium: 50, high: 80, ultra: 100 },
  lookDesert: { low: 30, medium: 35, high: 70, ultra: 110 },
  toyFigureCrowd: { low: 60, medium: 60, high: 60, ultra: 60 },
};

/** Estimated CI seconds of a Level's first, cold open in a shard. */
export const COLD_OPEN_SECONDS: Readonly<Record<string, number>> = {
  referenceDiorama: 0,
  referenceStorybook: 0,
  lookMeadow: 30,
  lookGlade: 100,
  lookVillage: 130,
  lookDesert: 40,
  toyFigureCrowd: 30,
};

/** A case without the readability capture costs this share of the estimate. */
export const NO_READABILITY_FACTOR = 0.6;

/** The estimate of a Level or Quality missing from the tables (a new case runs, just unbalanced). */
const UNKNOWN_CASE_SECONDS = 90;

/** Estimated CI seconds of one case, without its Level's cold open. */
export function estimatedCaseSeconds(visualCase: VisualCase): number {
  const seconds = CASE_SECONDS[visualCase.level]?.[visualCase.quality] ?? UNKNOWN_CASE_SECONDS;
  return needsReadabilityCapture(visualCase) ? seconds : seconds * NO_READABILITY_FACTOR;
}

/** Cases that run in one shard: a single case, or a whole series (its pairwise rule needs all). */
interface ShardUnit {
  readonly cases: VisualCase[];
  readonly seconds: number;
}

/** One shard being filled. */
interface ShardBin {
  readonly units: ShardUnit[];
  readonly levels: Set<string>;
  seconds: number;
}

/**
 * The cases of one visual shard, in manifest order. Units (a case, or a whole series) go from the
 * most to the least expensive into the shard that ends up with the smallest estimate, counting
 * the cold open of a Level the shard has not opened yet (ties: the lower index). The shards of one
 * count partition the cases; `null` returns every case.
 */
export function shardVisualCases(
  cases: readonly VisualCase[],
  shard: VisualShard | null,
): VisualCase[] {
  if (shard === null) return [...cases];
  const bins: ShardBin[] = Array.from(
    { length: shard.count },
    () => ({ units: [], levels: new Set<string>(), seconds: 0 }),
  );
  const units = visualUnits(cases).sort((a, b) => b.seconds - a.seconds); // stable: ties keep order
  for (const unit of units) {
    const level = unit.cases[0].level;
    let best = bins[0];
    let bestSeconds = Infinity;
    for (const bin of bins) {
      const cold = bin.levels.has(level) ? 0 : COLD_OPEN_SECONDS[level] ?? 0;
      const total = bin.seconds + unit.seconds + cold;
      if (total < bestSeconds) {
        best = bin;
        bestSeconds = total;
      }
    }
    best.units.push(unit);
    best.levels.add(level);
    best.seconds = bestSeconds;
  }
  const chosen = new Set(bins[shard.index - 1].units.flatMap((unit) => unit.cases));
  return cases.filter((item) => chosen.has(item));
}

/** Estimated CI seconds of every shard of `count` (for tuning the shard count and the tables). */
export function estimatedShardSeconds(cases: readonly VisualCase[], count: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const shardCases = shardVisualCases(cases, { index: i + 1, count });
    const levels = new Set(shardCases.map((item) => item.level));
    let seconds = 0;
    for (const level of levels) seconds += COLD_OPEN_SECONDS[level] ?? 0;
    for (const item of shardCases) seconds += estimatedCaseSeconds(item);
    return Math.round(seconds);
  });
}

/** The cases as shard units in manifest order: a case, or a series where its first case is. */
function visualUnits(cases: readonly VisualCase[]): ShardUnit[] {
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
    cases: group,
    seconds: group.reduce((sum, item) => sum + estimatedCaseSeconds(item), 0),
  }));
}
