/**
 * The soak clock (M18 §16.3): the run's time origin, which `deno task soak` sets only once every
 * participant is up (the bots joined, and the browser session joined and sampled its first heap).
 * The warm-up, the duration and the 25 % reference point of the growth checks all count from it,
 * so a slow browser start cannot use up the warm-up or move the heap reference.
 *
 * @module
 */

/** A clock that reads 0 until {@link SoakClock.start} and seconds since then afterwards. */
export class SoakClock {
  #startedAt: number | null = null;
  #startedIso = "";

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Sets the time origin to now (later calls do nothing). */
  start(): void {
    if (this.#startedAt !== null) return;
    this.#startedAt = this.now();
    this.#startedIso = new Date().toISOString();
  }

  /** True once {@link start} ran. */
  get started(): boolean {
    return this.#startedAt !== null;
  }

  /** The wall-clock time of {@link start} (ISO 8601; empty before it). */
  get startedIso(): string {
    return this.#startedIso;
  }

  /** Seconds since {@link start}; 0 before it (a sample taken while starting is at the origin). */
  readonly elapsedS = (): number =>
    this.#startedAt === null ? 0 : (this.now() - this.#startedAt) / 1000;
}
