/**
 * The per-Frame haptic request queue (M02 §9.3, M20 §6): preallocated typed arrays, so `play()` and
 * the dispatch allocate nothing. Each request remembers the Local Player slot it targets (-1: the
 * M02 route, the last used device). At dispatch every request is resolved to a target key (a pad
 * index or touch) and only the strongest request per key plays, ties going to the latest.
 *
 * Internal module (not exported from mod.ts).
 *
 * @module
 */

/** Capacity of the per-Frame request queue. */
export const HAPTIC_QUEUE_SIZE = 16;

/** Target key: the request has nowhere to play (no gamepad for that slot, no device). */
export const NO_TARGET = -1;
/** Target key: the last used gamepad, when its index is unknown. */
export const LAST_PAD_TARGET = -2;
/** Target key: navigator.vibrate. */
export const TOUCH_TARGET = -3;

/** Fixed-capacity queue of rumble requests for one Frame. */
export class HapticQueue {
  /** Low-frequency motor per entry. */
  readonly strong = new Float64Array(HAPTIC_QUEUE_SIZE);
  /** High-frequency motor per entry. */
  readonly weak = new Float64Array(HAPTIC_QUEUE_SIZE);
  /** Duration (ms) per entry. */
  readonly duration = new Float64Array(HAPTIC_QUEUE_SIZE);
  /** The Local Player slot per entry, or -1 for the last used device. */
  readonly slot = new Int8Array(HAPTIC_QUEUE_SIZE);
  /** Target keys resolved at dispatch ({@link resolveTargets}). */
  readonly target = new Int32Array(HAPTIC_QUEUE_SIZE);
  /** Order of arrival (ties go to the latest). */
  readonly #order = new Float64Array(HAPTIC_QUEUE_SIZE);
  #count = 0;
  #arrivals = 0;

  /** Queued requests this Frame. */
  get count(): number {
    return this.#count;
  }

  /** Queues one request; when full, the weakest entry gives way to a request at least as strong. */
  push(strong: number, weak: number, durationMs: number, slot: number): void {
    let index = this.#count;
    if (index === HAPTIC_QUEUE_SIZE) {
      index = 0;
      for (let i = 1; i < HAPTIC_QUEUE_SIZE; i++) {
        if (this.#strength(i) < this.#strength(index)) index = i;
      }
      if (strong + weak < this.#strength(index)) return;
    } else {
      this.#count += 1;
    }
    this.strong[index] = strong;
    this.weak[index] = weak;
    this.duration[index] = durationMs;
    this.slot[index] = slot;
    this.#order[index] = this.#arrivals++;
  }

  /** Drops every request. */
  clear(): void {
    this.#count = 0;
  }

  /**
   * Resolves each request's target key: `defaultTarget` for requests without a slot, else
   * `padOfSlot(slot)` (a pad index, or a negative number for none).
   */
  resolveTargets(defaultTarget: number, padOfSlot: ((slot: number) => number) | undefined): void {
    for (let i = 0; i < this.#count; i++) {
      const slot = this.slot[i];
      if (slot < 0) {
        this.target[i] = defaultTarget;
      } else {
        const pad = padOfSlot === undefined ? NO_TARGET : padOfSlot(slot);
        this.target[i] = pad >= 0 ? pad : NO_TARGET;
      }
    }
  }

  /** True when request `index` has a target and is the strongest (latest on ties) for it. */
  wins(index: number): boolean {
    const target = this.target[index];
    if (target === NO_TARGET) return false;
    const strength = this.#strength(index);
    for (let i = 0; i < this.#count; i++) {
      if (i === index || this.target[i] !== target) continue;
      const other = this.#strength(i);
      if (other > strength || (other === strength && this.#order[i] > this.#order[index])) {
        return false;
      }
    }
    return true;
  }

  #strength(index: number): number {
    return this.strong[index] + this.weak[index];
  }
}
