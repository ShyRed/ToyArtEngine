/**
 * The `auto` quality step-down monitor (M03 contract §8.7): a pure state machine fed by Frame
 * times. After a warm-up of 120 Frames following start or a switch, when the mean Frame time over
 * the last 3 s exceeds 20 ms it asks for one level down (`high → medium → low`). It never steps up
 * and steps down from each level at most once per Game. Allocation-free per Frame.
 *
 * @module
 */

import { QUALITY_LEVELS, type QualityLevel } from "../../quality.ts";

/** Frames ignored after start or a switch (compiles, warm-up hitches). */
export const AUTO_QUALITY_WARMUP_FRAMES = 120;
/** The averaging window (ms of Frame time). */
export const AUTO_QUALITY_WINDOW_MS = 3000;
/** Mean Frame time above which the monitor steps down (ms). */
export const AUTO_QUALITY_THRESHOLD_MS = 20;
/** Ring capacity: enough Frames for 3 s at 600 fps. */
const RING_CAPACITY = 2048;

/** The step-down monitor of one Game. */
export class AutoQualityMonitor {
  readonly #ring = new Float64Array(RING_CAPACITY);
  #start = 0;
  #count = 0;
  #sum = 0;
  #warmup = AUTO_QUALITY_WARMUP_FRAMES;
  #level: QualityLevel;
  /** Levels the monitor already stepped down from (at most once per level per Game). */
  readonly #steppedFrom = new Set<QualityLevel>();
  /** The mean of the full window that caused the last step (for TAE2014). */
  lastMeanMs = 0;

  constructor(level: QualityLevel) {
    this.#level = level;
  }

  /** The level the monitor believes is active. */
  get level(): QualityLevel {
    return this.#level;
  }

  /** Start over after start() or any Quality switch (manual or automatic): warm-up, empty window. */
  restart(level: QualityLevel): void {
    this.#level = level;
    this.#start = 0;
    this.#count = 0;
    this.#sum = 0;
    this.#warmup = AUTO_QUALITY_WARMUP_FRAMES;
  }

  /**
   * One Frame of `frameMs` (ignored when `active` is false: autoQuality off or the page hidden).
   * Returns the level to switch to, or null. The caller switches and then calls {@link restart}.
   */
  frame(frameMs: number, active: boolean): QualityLevel | null {
    if (!active || !(frameMs > 0) || !Number.isFinite(frameMs)) return null;
    if (this.#warmup > 0) {
      this.#warmup--;
      return null;
    }
    this.#push(frameMs);
    if (this.#sum < AUTO_QUALITY_WINDOW_MS) return null;
    const mean = this.#sum / this.#count;
    if (mean <= AUTO_QUALITY_THRESHOLD_MS) return null;
    const index = QUALITY_LEVELS.indexOf(this.#level);
    if (index <= 0 || this.#steppedFrom.has(this.#level)) return null;
    this.#steppedFrom.add(this.#level);
    this.lastMeanMs = mean;
    return QUALITY_LEVELS[index - 1];
  }

  /** Adds a Frame and drops the oldest ones the 3 s window no longer needs. */
  #push(frameMs: number): void {
    if (this.#count === RING_CAPACITY) this.#dropOldest();
    this.#ring[(this.#start + this.#count) % RING_CAPACITY] = frameMs;
    this.#count++;
    this.#sum += frameMs;
    while (this.#count > 1 && this.#sum - this.#ring[this.#start] >= AUTO_QUALITY_WINDOW_MS) {
      this.#dropOldest();
    }
  }

  #dropOldest(): void {
    this.#sum -= this.#ring[this.#start];
    this.#start = (this.#start + 1) % RING_CAPACITY;
    this.#count--;
  }
}
