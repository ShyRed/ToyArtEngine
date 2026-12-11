/**
 * One per-Frame bake budget shared by every bake that runs after the first playable Frame (M23
 * contract §9.3): Texture Bakes (`bake_runner.ts`) and Impostor bakes (`impostor_renderer.ts`)
 * both draw from the {@link BAKE_FRAME_BUDGET_MS} of a worked Frame. A bake asks
 * {@link FrameBakeBudget.open} before it submits and reports its submit time through
 * {@link FrameBakeBudget.spend}; once the Frame's spending passes the budget the Frame is closed,
 * and the overspend earns rest Frames (`bakeRestFrames`) in which neither consumer submits,
 * whoever caused it. So two kinds of bake never stack their cost into one Frame.
 *
 * The owner of the budget calls {@link FrameBakeBudget.beginFrame} once per worked Frame before
 * the consumers run (`visualMembersBeforeDraw`). Allocation-free.
 *
 * @module
 */

import { BAKE_FRAME_BUDGET_MS, bakeRestFrames } from "./bake_pacing.ts";

/** The bake budget of one backend (see the module doc). */
export class FrameBakeBudget {
  /** GPU submit time the bakes may spend per worked Frame on average, ms. */
  readonly budgetMs = BAKE_FRAME_BUDGET_MS;
  /** Rest Frames still to come after the current one. */
  #rest = 0;
  /** True when the current Frame is a rest Frame. */
  #resting = false;
  /** Submit time spent in the current Frame, ms. */
  #spentMs = 0;

  /** A worked Frame starts: a rest Frame is used up, or the Frame's budget is fresh. */
  beginFrame(): void {
    this.#resting = this.#rest > 0;
    if (this.#resting) this.#rest--;
    this.#spentMs = 0;
  }

  /** True when a bake may submit in this Frame: no rest Frame, and budget left. */
  get open(): boolean {
    return !this.#resting && this.#spentMs < this.budgetMs;
  }

  /** Rest Frames still to come after the current one. */
  get restFrames(): number {
    return this.#rest;
  }

  /**
   * A bake submitted work that took `submitMs`: spends the Frame's budget; a Frame whose spending
   * passed the budget closes and earns rest Frames that spread its cost to the budget per Frame.
   */
  spend(submitMs: number): void {
    if (!(submitMs > 0)) return;
    this.#spentMs += submitMs;
    if (this.#spentMs > this.budgetMs) {
      this.#rest = Math.max(this.#rest, bakeRestFrames(this.#spentMs));
    }
  }
}
