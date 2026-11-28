/**
 * The last 600 Frame durations for `renderer.frameTimes()` (M03 contract §8.3, the fps probe of
 * exit criterion 5). A fixed ring buffer: recording a Frame allocates nothing; reading copies.
 *
 * @module
 */

/** How many Frame durations `frameTimes()` keeps. */
export const FRAME_TIMES_CAPACITY = 600;

/** A ring buffer of Frame durations in ms. */
export class FrameTimes {
  readonly #ring = new Float64Array(FRAME_TIMES_CAPACITY);
  #next = 0;
  #count = 0;

  /** Records one Frame (non-finite or negative durations are ignored). Allocation-free. */
  record(frameMs: number): void {
    if (!(frameMs >= 0) || !Number.isFinite(frameMs)) return;
    this.#ring[this.#next] = frameMs;
    this.#next = (this.#next + 1) % FRAME_TIMES_CAPACITY;
    if (this.#count < FRAME_TIMES_CAPACITY) this.#count++;
  }

  /** The recorded durations, oldest first (a new array; not for per-Frame use). */
  toArray(): number[] {
    const out = new Array<number>(this.#count);
    const start = (this.#next - this.#count + FRAME_TIMES_CAPACITY) % FRAME_TIMES_CAPACITY;
    for (let index = 0; index < this.#count; index++) {
      out[index] = this.#ring[(start + index) % FRAME_TIMES_CAPACITY];
    }
    return out;
  }

  /** The most recent duration (0 before the first Frame). */
  get last(): number {
    return this.#count === 0
      ? 0
      : this.#ring[(this.#next - 1 + FRAME_TIMES_CAPACITY) % FRAME_TIMES_CAPACITY];
  }
}
