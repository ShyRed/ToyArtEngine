/**
 * The Frame source of a browser Game's settle loop (QA-24, M24 contract §3.2 step 4): the browser
 * loop calls {@link WorkFrames.worked} after every worked Frame (`state().frame` advanced), and a
 * quiet Frame of `game.work.settle()` waits for the next one. A hidden page renders no Frames, so a
 * wait ends after {@link HIDDEN_PAGE_FRAME_WAIT_MS} anyway, like `generatedContent.whenIdle()`'s
 * hidden-page fallback (M21 §11.2).
 *
 * Headless Games keep the registry's default (the next task); `TestWorld.settle()` steps a Tick
 * per quiet Frame instead.
 *
 * Internal module.
 *
 * @module
 */

/** Longest wait for the next worked Frame before a quiet Frame counts anyway, ms. */
export const HIDDEN_PAGE_FRAME_WAIT_MS = 1_000;

/** Wakes settle's quiet-Frame waits after each worked Frame. */
export class WorkFrames {
  #waiters: (() => void)[] = [];

  /** After a worked Frame: wakes every wait. Allocation-free when nothing waits. */
  worked(): void {
    if (this.#waiters.length === 0) return;
    const waiters = this.#waiters;
    this.#waiters = [];
    for (const wake of waiters) wake();
  }

  /** Resolves after the next worked Frame, or after {@link HIDDEN_PAGE_FRAME_WAIT_MS}. */
  readonly next = (): Promise<void> =>
    new Promise((resolve) => {
      const timer = setTimeout(done, HIDDEN_PAGE_FRAME_WAIT_MS);
      function done(): void {
        clearTimeout(timer);
        resolve();
      }
      this.#waiters.push(done);
    });
}
