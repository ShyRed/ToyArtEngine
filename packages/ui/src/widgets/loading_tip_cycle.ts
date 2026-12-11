/**
 * Which loading tip shows (UI-22, M22 contract §13.3): the tips a Game set through the engine seam
 * (`setLoadingTips`, the default Screens' `loadingTips`) are shown one at a time. Each load starts
 * at the next tip; while the loading screen stays up the tip changes every `intervalS` of real
 * time, except with reduced motion, where it changes only between loads.
 *
 * Internal module of the loading screen part. Allocation-free per Frame.
 *
 * @module
 */

/** The tip schedule of one runtime. */
export class LoadingTipCycle {
  #tips: readonly string[] = [];
  #intervalS = 0;
  /** Index of the tip shown now (-1: none). */
  #index = -1;
  /** Loads shown so far: the next load starts at this tip. */
  #loads = 0;
  #shownFor = 0;

  /** Sets the tips (String Table keys) and the seconds between them; [] shows none. */
  set(tips: readonly string[], intervalS: number): void {
    this.#tips = [...tips];
    this.#intervalS = Number.isFinite(intervalS) && intervalS > 0 ? intervalS : 0;
    this.#index = -1;
  }

  /** The key of the tip shown now, or null without tips. */
  get current(): string | null {
    return this.#index < 0 || this.#tips.length === 0 ? null : this.#tips[this.#index];
  }

  /** A load became visible: its first tip is the one after the previous load's first. */
  start(): void {
    this.#shownFor = 0;
    if (this.#tips.length === 0) {
      this.#index = -1;
      return;
    }
    this.#index = this.#loads % this.#tips.length;
    this.#loads += 1;
  }

  /**
   * Advances by a visible Frame of `frame.realDelta` seconds; true when the tip changed. With
   * `reduceMotion` the tip stays until the next load.
   */
  advance(frame: { readonly realDelta: number }, reduceMotion: boolean): boolean {
    const count = this.#tips.length;
    if (count < 2 || this.#index < 0 || this.#intervalS === 0 || reduceMotion) return false;
    this.#shownFor += frame.realDelta;
    if (this.#shownFor + 1e-9 < this.#intervalS) return false;
    this.#shownFor = 0;
    this.#index = (this.#index + 1) % count;
    return true;
  }
}
