/**
 * The per-Frame Chunk activation budget (M13 §5, PERF-10): a Frame runs work units while
 * `hasTime()`; a unit is never split, so units stay well under the budget.
 * `overBudgetFrames` counts Frames that started a unit after the budget was spent (a scheduler bug;
 * must stay 0).
 *
 * M13 seed: the public types; stream C implements the bodies.
 *
 * @module
 */

/** Main-thread Chunk activation budget per Frame, ms (PERF-10, TUNED). */
export const STREAMING_FRAME_BUDGET_MS = 2;

/** Timing of the activation work. */
export interface FrameBudgetStats {
  /** Frames measured. */
  frames: number;
  /** Work in the last Frame, ms. */
  lastMs: number;
  /** Most work in one Frame, ms. */
  maxMs: number;
  /** 95th percentile over the last 600 Frames, ms. */
  p95Ms: number;
  /** Frames that started a unit after the budget was spent (must stay 0). */
  overBudgetFrames: number;
}

/** Times work units against a per-Frame budget. */
export class FrameBudget {
  /**
   * @param budgetMs The budget per Frame, ms (default {@link STREAMING_FRAME_BUDGET_MS}).
   * @param now The clock, ms (default `performance.now`).
   */
  constructor(
    budgetMs: number = STREAMING_FRAME_BUDGET_MS,
    now: () => number = () => performance.now(),
  ) {
    void budgetMs;
    void now;
  }

  /** Starts a Frame; carriedMs is work done elsewhere for this Frame (physics colliders). */
  begin(carriedMs?: number): void {
    void carriedMs;
    throw new Error("M13: not implemented");
  }

  /** True while the Frame's budget has time left for another unit. */
  hasTime(): boolean {
    throw new Error("M13: not implemented");
  }

  /** Records one finished unit. */
  spend(ms: number): void {
    void ms;
    throw new Error("M13: not implemented");
  }

  /** Ends the Frame and updates the stats. */
  end(): void {
    throw new Error("M13: not implemented");
  }

  /** The timing so far. */
  get stats(): Readonly<FrameBudgetStats> {
    throw new Error("M13: not implemented");
  }
}
