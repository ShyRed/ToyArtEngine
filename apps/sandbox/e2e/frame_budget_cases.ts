/**
 * The cases of `frame_budget.e2e.ts` and their split over the `frame-budget-*` CI shards (M18
 * contract §17). A module of its own without Playwright, so `e2e_shards_test.ts` can check the
 * shards under the narrow unit test permissions. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import { LOOK_LEVELS } from "./look_levels.ts";
import { parseVisualShard, shardCases } from "./visual_runner.ts";

/** The Levels of the frame budget. */
export const FRAME_BUDGET_LEVELS = [
  "referenceDiorama",
  "referenceStorybook",
  "platformerCourse",
  "topdownYard",
  "thirdpersonPark",
] as const;

/**
 * The four Look Target Levels (M21 §18.3): measured after `generation.whenIdle()`, and skipped
 * with a note while their Level file does not exist yet (`look_levels.ts`).
 */
export const FRAME_BUDGET_LOOK_LEVELS: readonly string[] = LOOK_LEVELS.map((level) => level.name);

/** One frame budget case. */
export type FrameBudgetCase =
  | {
    readonly kind: "level";
    readonly level: string;
    readonly quality: "high" | "low";
    /** M21 Look Targets: wait for generated content before measuring. */
    readonly look?: true;
  }
  | { readonly kind: "remotePlayers" };

/**
 * The cases in order: every Level at `high`, then at `low`, then the remote Players case, then the
 * Look Target Levels at `high` and `low` (M21).
 */
export const FRAME_BUDGET_CASES: readonly FrameBudgetCase[] = [
  ...(["high", "low"] as const).flatMap((quality) =>
    FRAME_BUDGET_LEVELS.map((level) => ({ kind: "level" as const, level, quality }))
  ),
  { kind: "remotePlayers" },
  ...(["high", "low"] as const).flatMap((quality) =>
    FRAME_BUDGET_LOOK_LEVELS.map((level) => ({
      kind: "level" as const,
      level,
      quality,
      look: true as const,
    }))
  ),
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
