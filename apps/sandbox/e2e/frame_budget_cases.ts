/**
 * The cases of `frame_budget.e2e.ts` and their split over the `frame-budget-*` CI shards (M18
 * contract §17). A module of its own without Playwright, so `e2e_shards_test.ts` can check the
 * shards under the narrow unit test permissions. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import { parseVisualShard, shardCases } from "./visual_runner.ts";

/** The Levels of the frame budget. */
export const FRAME_BUDGET_LEVELS = [
  "referenceDiorama",
  "referenceStorybook",
  "platformerCourse",
  "topdownYard",
  "thirdpersonPark",
] as const;

/** The cases in order: every Level at `high`, then at `low`, then the remote Players case. */
export const FRAME_BUDGET_CASES: readonly (
  | { readonly kind: "level"; readonly level: string; readonly quality: "high" | "low" }
  | { readonly kind: "remotePlayers" }
)[] = [
  ...(["high", "low"] as const).flatMap((quality) =>
    FRAME_BUDGET_LEVELS.map((level) => ({ kind: "level" as const, level, quality }))
  ),
  { kind: "remotePlayers" },
];

/** The cases of this run (`TOYART_E2E_FRAME_BUDGET_SHARD`, the `<index>/<count>` syntax of QA-04). */
export function frameBudgetCases(shard: string | undefined): typeof FRAME_BUDGET_CASES {
  try {
    return shardCases(FRAME_BUDGET_CASES, parseVisualShard(shard));
  } catch {
    throw new Error(
      `TOYART_E2E_FRAME_BUDGET_SHARD must be <index>/<count> with 1 <= index <= count, got "${shard}"`,
    );
  }
}
