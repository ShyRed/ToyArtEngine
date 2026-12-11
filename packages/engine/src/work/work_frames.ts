/**
 * The Frame source of a browser Game's settle loop (QA-24, M24 contract §3.2 step 4): the browser
 * loop calls {@link WorkFrames.worked} after every worked Frame (`state().frame` advanced), and a
 * quiet Frame of `game.work.settle()` waits for the next one. A hidden page renders no Frames, so
 * while the page is hidden a wait ends after {@link HIDDEN_PAGE_FRAME_WAIT_MS} anyway, like
 * `generatedContent.whenIdle()`'s hidden-page fallback (M21 §11.2). A visible page waits for a
 * worked Frame however long it takes (an Edit Mode Frame every second, a slow software-GPU Frame):
 * counting a quiet Frame that no Frame worked would let settle resolve before the next Frame's
 * work starts. Each wait asks the loop for a Frame ({@link RequestFrame}, `game.frameRate.requestFrame`),
 * so a loop that works Frames only on request (a still title's `holdStill()`, an idle Edit Mode)
 * still advances the work settle waits for instead of leaving it to time out (M22 §13.2).
 *
 * Headless Games keep the registry's default (the next task); `TestWorld.settle()` steps a Tick
 * per quiet Frame instead.
 *
 * Internal module.
 *
 * @module
 */

/** Longest wait for the next worked Frame on a hidden page before a quiet Frame counts anyway, ms. */
export const HIDDEN_PAGE_FRAME_WAIT_MS = 1_000;

/** True while the page is hidden; default: `document.visibilityState === "hidden"`. */
export type PageHidden = () => boolean;

/** Asks the browser loop to work a Frame soon (`game.frameRate.requestFrame`). */
export type RequestFrame = () => void;

/** One wait of {@link WorkFrames.next}. */
interface FrameWaiter {
  readonly resolve: () => void;
  /** The hidden-page fallback timer, while armed. */
  timer: ReturnType<typeof setTimeout> | undefined;
}

/** The page's visibility from the global `document` (visible without one). */
function documentHidden(): boolean {
  const page = (globalThis as { document?: { visibilityState?: string } }).document;
  return page?.visibilityState === "hidden";
}

/** Wakes settle's quiet-Frame waits after each worked Frame. */
export class WorkFrames {
  #waiters: FrameWaiter[] = [];
  readonly #hidden: PageHidden;
  readonly #hiddenWaitMs: number;
  readonly #requestFrame: RequestFrame;

  /**
   * @param hidden Whether the page is hidden now (tests pass their own).
   * @param hiddenWaitMs The hidden-page fallback, ms (tests shorten it).
   * @param requestFrame Asks the loop for a Frame on every wait (default: nothing).
   */
  constructor(
    hidden: PageHidden = documentHidden,
    hiddenWaitMs = HIDDEN_PAGE_FRAME_WAIT_MS,
    requestFrame: RequestFrame = () => {},
  ) {
    this.#hidden = hidden;
    this.#hiddenWaitMs = hiddenWaitMs;
    this.#requestFrame = requestFrame;
  }

  /** After a worked Frame: wakes every wait. Allocation-free when nothing waits. */
  worked(): void {
    if (this.#waiters.length === 0) return;
    const waiters = this.#waiters;
    this.#waiters = [];
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve();
    }
  }

  /**
   * After the page's visibility changed (the loop's `visibilitychange` listener): arms the
   * hidden-page fallback of every pending wait when the page is hidden, disarms it when visible.
   */
  visibilityChanged(): void {
    const hidden = this.#hidden();
    for (const waiter of this.#waiters) {
      if (hidden) this.#arm(waiter);
      else this.#disarm(waiter);
    }
  }

  /**
   * Resolves after the next worked Frame, or after {@link HIDDEN_PAGE_FRAME_WAIT_MS} while the page
   * is hidden. Asks the loop for that Frame.
   */
  readonly next = (): Promise<void> =>
    new Promise((resolve) => {
      const waiter: FrameWaiter = { resolve, timer: undefined };
      this.#waiters.push(waiter);
      if (this.#hidden()) this.#arm(waiter);
      this.#requestFrame();
    });

  /** Number of waits not resolved yet (for tests). */
  get waiting(): number {
    return this.#waiters.length;
  }

  #arm(waiter: FrameWaiter): void {
    if (waiter.timer !== undefined) return;
    waiter.timer = setTimeout(() => {
      const index = this.#waiters.indexOf(waiter);
      if (index >= 0) this.#waiters.splice(index, 1);
      waiter.resolve();
    }, this.#hiddenWaitMs);
  }

  #disarm(waiter: FrameWaiter): void {
    clearTimeout(waiter.timer);
    waiter.timer = undefined;
  }
}
