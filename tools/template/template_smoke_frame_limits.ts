/**
 * The frame limits a Starter Template's `frame-budget` case is held to (M23 §3.2): the Budget
 * File's `limits.frame.desktopHigh` at `high` and `limits.frame.mobileLow` at `low`, the same for
 * every starter. The Budget File itself is never changed (M23 I1).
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
}

/** The limits of a case at `quality`: the Budget File's `desktopHigh` or `mobileLow`. */
export function starterFrameLimits(
  budgets: PerfBudgets,
  quality: StarterFrameQuality,
): StarterFrameLimits {
  const limits = quality === "high"
    ? budgets.limits.frame.desktopHigh
    : budgets.limits.frame.mobileLow;
  return { drawCalls: limits.drawCalls, triangles: limits.triangles };
}

/**
 * TAE9733 for a record over its limits (draw calls first, then triangles; {@link
 * starterFrameLimits}), naming the largest pass of the peak sample it is about; null within the
 * limits.
 */
export function frameBudgetBreach(
  template: string,
  record: FrameBudgetPassRecord,
  budgets: PerfBudgets,
): ToolchainError | null {
  const limits = starterFrameLimits(budgets, record.quality);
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
