/**
 * `deno task bench:accept <artifact.json…>` (QA-08, PERF-11; M18 §15.1, ADR 0117): writes the
 * Calibrated Ratios of one or more `bench:check --artifact` files into the budget file's
 * `benchmarks`, replacing the previous baselines. With several artifacts each id gets the median
 * of its ratios. Baselines come from the CI `bench` job's artifact (`bench-results`), never from
 * a developer machine.
 *
 * @module
 */

import { BUDGETS_PATH, formatBudgets, type PerfBudgets, readBudgets } from "./budgets.ts";

/** The median of a non-empty list. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The `benchmarks` of an artifact's parsed JSON; throws on a file that is not one. */
export function artifactRatios(json: unknown, name: string): Readonly<Record<string, number>> {
  const benchmarks = (json as { benchmarks?: unknown } | null)?.benchmarks;
  if (typeof benchmarks !== "object" || benchmarks === null || Array.isArray(benchmarks)) {
    throw new Error(`${name} is not a bench:check artifact (no "benchmarks" object)`);
  }
  for (const [id, ratio] of Object.entries(benchmarks)) {
    if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio < 0) {
      throw new Error(`${name}: benchmarks.${id} is not a non-negative number`);
    }
  }
  return benchmarks as Record<string, number>;
}

/** The new baselines: per id the median over the artifacts that have it, ids sorted. */
export function acceptedBenchmarks(
  artifacts: readonly Readonly<Record<string, number>>[],
): Record<string, number> {
  const values = new Map<string, number[]>();
  for (const artifact of artifacts) {
    for (const [id, ratio] of Object.entries(artifact)) {
      values.set(id, [...(values.get(id) ?? []), ratio]);
    }
  }
  return Object.fromEntries(
    [...values].sort(([a], [b]) => a.localeCompare(b)).map(([id, list]) => [id, median(list)]),
  );
}

/** The budget file with `benchmarks` replaced. */
export function acceptBenchmarks(
  budgets: PerfBudgets,
  benchmarks: Readonly<Record<string, number>>,
): PerfBudgets {
  return { ...budgets, benchmarks };
}

/** Reads the artifacts, writes the budget file; returns the exit code. */
export async function runBenchAccept(
  files: readonly string[],
  budgetsPath: string | URL = BUDGETS_PATH,
): Promise<number> {
  if (files.length === 0) {
    console.error("bench:accept: name at least one artifact (bench-results/bench.json)");
    return 1;
  }
  const artifacts = await Promise.all(
    files.map(async (file) => artifactRatios(JSON.parse(await Deno.readTextFile(file)), file)),
  );
  const benchmarks = acceptedBenchmarks(artifacts);
  const budgets = await readBudgets(budgetsPath);
  await Deno.writeTextFile(budgetsPath, formatBudgets(acceptBenchmarks(budgets, benchmarks)));
  console.log(
    `bench:accept wrote ${
      Object.keys(benchmarks).length
    } benchmark baselines from ${files.length} artifact(s)`,
  );
  return 0;
}

if (import.meta.main) {
  try {
    Deno.exit(await runBenchAccept(Deno.args));
  } catch (error) {
    console.error(`bench:accept: ${error instanceof Error ? error.message : String(error)}`);
    Deno.exit(1);
  }
}
