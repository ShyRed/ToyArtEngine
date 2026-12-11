/**
 * The frame limits a Starter Template's `frame-budget` case is held to (M23 §3.2): the Budget
 * File's `limits.frame.desktopHigh` at `high` and `limits.frame.mobileLow` at `low`, except for a
 * case listed in {@link STARTER_FRAME_BUDGET_EXCEPTIONS}, which is held to its own ceiling until
 * the decision it waits for is made. The Budget File itself is never changed (M23 I1).
 *
 * @module
 */

import { renderPassEntries } from "../../packages/engine/src/profiling/render_pass_entries.ts";
import type { FrameBudgetPassRecord } from "../../apps/sandbox/e2e/frame_budget_passes.ts";
import type { PerfBudgets } from "../perf/budgets.ts";
import { type ToolchainError, toolchainErrors } from "../toolchain/toolchain_errors.ts";

/** A measured Quality of the step. */
export type StarterFrameQuality = "low" | "high";

/** The draw-call and triangle limits one case is checked against. */
export interface StarterFrameLimits {
  readonly drawCalls: number;
  readonly triangles: number;
  /** The exception that set a limit, or null when both come from the Budget File. */
  readonly exception: StarterFrameBudgetException | null;
}

/**
 * A starter case held to its own ceiling instead of the Budget File's limit, like the sandbox's
 * `DRAW_CALL_EXCEPTIONS`: a regression past the ceiling still fails the step with TAE9733, and
 * the step logs every case that is over the Budget File's limit but within its ceiling.
 */
export interface StarterFrameBudgetException {
  readonly template: string;
  readonly quality: StarterFrameQuality;
  /** The ceiling for draw calls; absent: the Budget File's limit. */
  readonly drawCalls?: number;
  /** The ceiling for triangles; absent: the Budget File's limit. */
  readonly triangles?: number;
  /** Why the case is over the limit and what lifts the exception. */
  readonly reason: string;
}

/**
 * The open starter exceptions (M23 §3.2 and §6.3 notes). The open-world starter's `high` case
 * measured 2,171,912 triangles in the step (SwiftShader) after the §6.3 tuning; its floor without
 * decor or trees is about 1.46 M (Grass Field 838 k, terrain 268 k, shadow maps 221 k, sea 131 k),
 * and which of those gives way is an owner decision. The ceiling (TUNED) is about 6 % above the
 * measurement, so any regression of the tuned content still fails.
 */
export const STARTER_FRAME_BUDGET_EXCEPTIONS: readonly StarterFrameBudgetException[] = [
  {
    template: "toyart-openworld",
    quality: "high",
    triangles: 2_300_000,
    reason: "level.meadow's triangle floor at high (M23 §6.3) awaits an owner decision",
  },
];

/** The limits of `template`'s case at `quality`: the Budget File's, or its exception's ceilings. */
export function starterFrameLimits(
  budgets: PerfBudgets,
  template: string,
  quality: StarterFrameQuality,
  exceptions: readonly StarterFrameBudgetException[] = STARTER_FRAME_BUDGET_EXCEPTIONS,
): StarterFrameLimits {
  const limits = quality === "high"
    ? budgets.limits.frame.desktopHigh
    : budgets.limits.frame.mobileLow;
  const exception =
    exceptions.find((item) => item.template === template && item.quality === quality) ?? null;
  return {
    drawCalls: exception?.drawCalls ?? limits.drawCalls,
    triangles: exception?.triangles ?? limits.triangles,
    exception,
  };
}

/**
 * TAE9733 for a record over its limits (draw calls first, then triangles; {@link
 * starterFrameLimits}: the Budget File's, or a starter exception's ceilings), naming the largest
 * pass of the peak sample it is about; null within the limits.
 */
export function frameBudgetBreach(
  template: string,
  record: FrameBudgetPassRecord,
  budgets: PerfBudgets,
): ToolchainError | null {
  const limits = starterFrameLimits(budgets, template, record.quality);
  const testCase = `${record.level} at ${record.quality}`;
  if (record.drawCalls > limits.drawCalls) {
    const [largest] = renderPassEntries(record.passes);
    return toolchainErrors.starterOverFrameBudget({
      template,
      testCase,
      drawCalls: record.drawCalls,
      limit: limits.drawCalls,
      largestPass: largest?.name ?? "none",
      largestPassDraws: largest?.drawCalls ?? 0,
    });
  }
  const trianglePeak = record.trianglePeak;
  if (trianglePeak.triangles > limits.triangles) {
    const entries = renderPassEntries(trianglePeak.passes)
      .sort((a, b) => b.triangles - a.triangles);
    const [largest] = entries;
    return toolchainErrors.starterOverFrameBudget({
      template,
      testCase,
      drawCalls: trianglePeak.triangles,
      limit: limits.triangles,
      largestPass: largest?.name ?? "none",
      largestPassDraws: largest?.triangles ?? 0,
      measure: "triangles",
    });
  }
  return null;
}

/**
 * The line logged for a record held to a starter exception that is over the Budget File's limit
 * but within its ceiling, so the open exception stays visible in every run; null otherwise.
 */
export function frameBudgetExceptionNotice(
  template: string,
  record: FrameBudgetPassRecord,
  budgets: PerfBudgets,
): string | null {
  const { exception } = starterFrameLimits(budgets, template, record.quality);
  if (exception === null) return null;
  const file = starterFrameLimits(budgets, template, record.quality, []);
  const over: string[] = [];
  if (record.drawCalls > file.drawCalls) {
    over.push(`${record.drawCalls} draw calls (limit ${file.drawCalls})`);
  }
  if (record.trianglePeak.triangles > file.triangles) {
    over.push(`${record.trianglePeak.triangles} triangles (limit ${file.triangles})`);
  }
  if (over.length === 0) return null;
  return `template:smoke: ${template} ${record.level} at ${record.quality} is over the Budget ` +
    `File with ${over.join(" and ")}, within its exception: ${exception.reason}.`;
}
