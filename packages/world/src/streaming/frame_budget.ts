/**
 * The per-Frame Chunk activation budget (M13 §5, PERF-10): a Frame runs work units while
 * `hasTime()`; a unit is never split, so units stay well under the budget.
 * `overBudgetFrames` counts Frames that started a unit after the budget was spent (a scheduler bug;
 * must stay 0).
 *
 * A Frame's work is the carried time plus the larger of the recorded units (`spend`) and the time
 * since `begin` on the clock, so a caller that forgets to `spend` still stops in time. The p95 is
 * computed lazily from a ring of the last {@link FRAME_BUDGET_WINDOW} Frames; nothing allocates
 * after construction.
 *
 * @module
 */

/** Main-thread Chunk activation budget per Frame, ms (PERF-10, TUNED). */
export const STREAMING_FRAME_BUDGET_MS = 2;
/** Frames the p95 looks back over. */
export const FRAME_BUDGET_WINDOW = 600;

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
  readonly #budgetMs: number;
  readonly #now: () => number;
  readonly #window = new Float64Array(FRAME_BUDGET_WINDOW);
  readonly #sorted = new Float64Array(FRAME_BUDGET_WINDOW);
  readonly #stats: FrameBudgetStats = {
    frames: 0,
    lastMs: 0,
    maxMs: 0,
    p95Ms: 0,
    overBudgetFrames: 0,
  };
  #p95Dirty = false;
  #inFrame = false;
  #startedAt = 0;
  #carriedMs = 0;
  #spentMs = 0;
  #over = false;

  /**
   * @param budgetMs The budget per Frame, ms (default {@link STREAMING_FRAME_BUDGET_MS}); > 0.
   * @param now The clock, ms (default `performance.now`).
   */
  constructor(
    budgetMs: number = STREAMING_FRAME_BUDGET_MS,
    now: () => number = () => performance.now(),
  ) {
    if (!(budgetMs > 0) || !Number.isFinite(budgetMs)) {
      throw new RangeError(`FrameBudget: budgetMs must be a finite number > 0, got ${budgetMs}`);
    }
    this.#budgetMs = budgetMs;
    this.#now = now;
  }

  /** The budget per Frame, ms. */
  get budgetMs(): number {
    return this.#budgetMs;
  }

  /** Starts a Frame; carriedMs is work done elsewhere for this Frame (physics colliders). */
  begin(carriedMs = 0): void {
    if (this.#inFrame) this.end();
    this.#inFrame = true;
    this.#startedAt = this.#now();
    this.#carriedMs = Number.isFinite(carriedMs) && carriedMs > 0 ? carriedMs : 0;
    this.#spentMs = 0;
    this.#over = false;
  }

  /** True while the Frame's budget has time left for another unit (false outside a Frame). */
  hasTime(): boolean {
    return this.#inFrame && this.#used() < this.#budgetMs;
  }

  /** Records one finished unit. A unit recorded after the budget was spent marks the Frame over budget. */
  spend(ms: number): void {
    if (!this.#inFrame) return;
    if (this.#carriedMs + this.#spentMs >= this.#budgetMs) this.#over = true;
    if (Number.isFinite(ms) && ms > 0) this.#spentMs += ms;
  }

  /** Ends the Frame and updates the stats (nothing outside a Frame). */
  end(): void {
    if (!this.#inFrame) return;
    this.#inFrame = false;
    const work = this.#carriedMs + this.#spentMs;
    const stats = this.#stats;
    this.#window[stats.frames % FRAME_BUDGET_WINDOW] = work;
    stats.frames += 1;
    stats.lastMs = work;
    if (work > stats.maxMs) stats.maxMs = work;
    if (this.#over) stats.overBudgetFrames += 1;
    this.#p95Dirty = true;
  }

  /** The timing so far (one object, updated in place). */
  get stats(): Readonly<FrameBudgetStats> {
    if (this.#p95Dirty) {
      this.#p95Dirty = false;
      this.#stats.p95Ms = this.#percentile95();
    }
    return this.#stats;
  }

  /** Work so far in this Frame, ms. */
  #used(): number {
    return this.#carriedMs + Math.max(this.#spentMs, this.#now() - this.#startedAt);
  }

  /** The 95th percentile (nearest rank) of the Frames in the window. */
  #percentile95(): number {
    const count = Math.min(this.#stats.frames, FRAME_BUDGET_WINDOW);
    if (count === 0) return 0;
    const sorted = this.#sorted;
    for (let i = 0; i < FRAME_BUDGET_WINDOW; i++) {
      sorted[i] = i < count ? this.#window[i] : Infinity; // unused slots sort last
    }
    sorted.sort();
    return sorted[Math.max(0, Math.ceil(count * 0.95) - 1)];
  }
}
