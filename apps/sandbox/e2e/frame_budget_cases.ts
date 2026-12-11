/**
 * The cases of `frame_budget.e2e.ts` and their split over the `frame-budget-*` CI shards (M18
 * contract §17). A module of its own without Playwright, so `e2e_shards_test.ts` can check the
 * shards under the narrow unit test permissions. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import { LOOK_LEVELS } from "./look_levels.ts";
import { frameBudgetShardCases } from "./frame_budget_shards.ts";
import { parseVisualShard } from "./visual_runner.ts";

/** The Levels of the frame budget. */
export const FRAME_BUDGET_LEVELS = [
  "referenceDiorama",
  "referenceStorybook",
  "platformerCourse",
  "topdownYard",
  "thirdpersonPark",
] as const;

/**
 * The four Look Target Levels (M21 §18.3): measured like every case once the engine settled (M24
 * §3.5); a missing Level file fails the case (`requireLevel` in `look_levels.ts`).
 */
export const FRAME_BUDGET_LOOK_LEVELS: readonly string[] = LOOK_LEVELS.map((level) => level.name);

/**
 * The demo Levels of the frame budget (M23 §3.1), by the names the demo's `?level=` takes
 * (`apps/demo/src/start_level.ts`).
 */
export const FRAME_BUDGET_DEMO_LEVELS: readonly string[] = ["tabletop", "shelfOne", "windowsill"];

/** The app a Level case opens: the sandbox build (`SANDBOX_URL`) or the demo build (`DEMO_URL`). */
export type FrameBudgetApp = "sandbox" | "demo";

/** One frame budget case (since M23 a Level case names its app). */
export type FrameBudgetCase =
  | {
    readonly kind: "level";
    /** Default "sandbox"; "demo" opens `DEMO_URL` (the demo build). */
    readonly app?: FrameBudgetApp;
    readonly level: string;
    readonly quality: "high" | "low";
    /** An M21 Look Target Level (since M24 every case settles before it measures). */
    readonly look?: true;
  }
  | { readonly kind: "remotePlayers" };

/**
 * The cases in order: every Level at `high`, then at `low`, then the remote Players case, then the
 * Look Target Levels at `high` and `low` (M21), then the demo Levels at `high` and `low` (M23).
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
  ...(["high", "low"] as const).flatMap((quality) =>
    FRAME_BUDGET_DEMO_LEVELS.map((level) => ({
      kind: "level" as const,
      app: "demo" as const,
      level,
      quality,
    }))
  ),
];

/** The app of a case: its `app`, else the sandbox. */
export function frameBudgetApp(item: FrameBudgetCase): FrameBudgetApp {
  return item.kind === "level" ? item.app ?? "sandbox" : "sandbox";
}

/**
 * A case allowed above the budget's draw calls until a later milestone fixes it: the check uses
 * `drawCalls` as its ceiling instead, so the case still fails if it grows further.
 */
export interface DrawCallException {
  readonly level: string;
  readonly quality: "high" | "low";
  /** The ceiling, a little above the measured count. */
  readonly drawCalls: number;
  /** The milestone and feature ID that bring the case back under the budget. */
  readonly until: string;
}

/**
 * The draw-call exceptions: none since M23 (§3.1). The M21 one (lookGlade at `high`, 350 until
 * M23 PERF-15) is gone with the Impostor Owner Batches; the type and {@link drawCallLimit} stay
 * for later milestones.
 */
export const DRAW_CALL_EXCEPTIONS: readonly DrawCallException[] = [];

/** The draw-call ceiling of a case: its exception's, else the budget's `budgetDrawCalls`. */
export function drawCallLimit(
  level: string,
  quality: "high" | "low",
  budgetDrawCalls: number,
): { readonly drawCalls: number; readonly exception: DrawCallException | null } {
  const exception =
    DRAW_CALL_EXCEPTIONS.find((item) => item.level === level && item.quality === quality) ?? null;
  return { drawCalls: exception?.drawCalls ?? budgetDrawCalls, exception };
}

/**
 * The cases of this run (`TOYART_E2E_FRAME_BUDGET_SHARD`, the `<index>/<count>` syntax of QA-04),
 * balanced by measured weight (`frame_budget_shards.ts`, M24 §7.2).
 */
export function frameBudgetCases(shard: string | undefined): typeof FRAME_BUDGET_CASES {
  try {
    return frameBudgetShardCases(FRAME_BUDGET_CASES, parseVisualShard(shard));
  } catch {
    throw new Error(
      `TOYART_E2E_FRAME_BUDGET_SHARD must be <index>/<count> with 1 <= index <= count, got "${shard}"`,
    );
  }
}
