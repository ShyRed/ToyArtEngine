/**
 * Adaptive Quality (PERF-08; M18 contract §8.3, ADR 0119), pure; replaces the M03 §8.7 step-down
 * monitor. Dynamic resolution holds the frame budget first; a Quality step is the second lever:
 *
 * - Step down one level when, after the {@link ADAPTIVE_QUALITY_WARMUP_FRAMES}-Frame warm-up,
 *   dynamic resolution sits at its floor (or is disabled) and the mean frame interval over the
 *   last 3 s exceeds 1.25 T (`T = 1000 / targetFps`). At most once per level per Game.
 * - Step up one level, once per Game, when the level is below `high`, dynamic resolution has sat
 *   at its ceiling for 10 s, and over that time every Frame's GPU time (timestamp queries) and
 *   Frame work stayed at or below 0.4 T. Without GPU timing it never steps up. It never steps up
 *   into a level it already stepped down from (that level measured too slow), and it does not count
 *   headroom while the target is relaxed (paused, unfocused or idle, §7): `T` is then the 30 fps
 *   (or 1 fps) background rate, not the gameplay budget the next level has to fit.
 * - Since M21 (§3.3): steps down `ultra → high` like any step, but never steps up into `ultra`
 *   (the step up stays inside {@link AUTO_QUALITY_LEVELS}).
 *
 * The once-per-Game memory ({@link AdaptiveQualityMemory}) outlives a backend, so a device loss
 * recovery does not grant a second step. Inputs travel in an {@link AdaptiveFrameSample} (no
 * fractional call arguments, PERF-05); nothing allocates per Frame.
 *
 * @module
 */

import { AUTO_QUALITY_LEVELS, QUALITY_LEVELS, type QualityLevel } from "../../quality.ts";
import type { ResolutionFrameSample } from "./dynamic_resolution.ts";

/** Frames ignored after start or a switch (compiles, warm-up hitches). */
export const ADAPTIVE_QUALITY_WARMUP_FRAMES = 120;
/** The step-down averaging window (ms of frame intervals). */
export const ADAPTIVE_QUALITY_DOWN_WINDOW_MS = 3000;
/** Step down above this multiple of the frame budget. */
export const ADAPTIVE_QUALITY_DOWN_RATIO = 1.25;
/** How long dynamic resolution must sit at its ceiling with headroom before a step up (ms). */
export const ADAPTIVE_QUALITY_UP_HOLD_MS = 10_000;
/** GPU time and Frame work must stay at or below this multiple of the frame budget to step up. */
export const ADAPTIVE_QUALITY_UP_RATIO = 0.4;
/** Ring capacity: enough Frames for 3 s at 600 fps. */
const RING_CAPACITY = 2048;

/** What one Game remembers across backends (device loss recovery creates a new one). */
export interface AdaptiveQualityMemory {
  /** Levels Adaptive Quality already stepped down from. */
  readonly steppedFrom: Set<QualityLevel>;
  /** True once Adaptive Quality stepped up (once per Game). */
  steppedUp: boolean;
}

/** A fresh memory (one per Renderer). */
export function createAdaptiveQualityMemory(): AdaptiveQualityMemory {
  return { steppedFrom: new Set(), steppedUp: false };
}

/** One worked Frame's inputs (refilled in place by the caller). */
export interface AdaptiveFrameSample extends ResolutionFrameSample {
  /** Render's CPU work of the Frame (ms); NaN when unknown. */
  frameWorkMs: number;
  /** Dynamic resolution is at its floor or disabled. */
  dynamicAtFloor: boolean;
  /** Dynamic resolution is at its ceiling. */
  dynamicAtCeiling: boolean;
  /**
   * The target is lowered for a pause, lost focus or idle Edit Mode (`game.frameRate.state.reason`
   * `paused`, `unfocused` or `idle`, §7): no step-up headroom is counted against it.
   */
  targetRelaxed: boolean;
}

/** The Adaptive Quality controller of one backend (see the module doc). */
export class AdaptiveQuality {
  readonly #ring = new Float64Array(RING_CAPACITY);
  readonly #memory: AdaptiveQualityMemory;
  #start = 0;
  #count = 0;
  #sum = 0;
  #warmup = ADAPTIVE_QUALITY_WARMUP_FRAMES;
  #level: QualityLevel;
  /** Interval time the step-up conditions have held without a break. */
  #headroomMs = 0;
  /** Mean interval of the window that caused the last step down (TAE2014). */
  lastMeanMs = 0;
  /** GPU time of the Frame that completed the last step up (TAE2020). */
  lastGpuMs = 0;

  constructor(level: QualityLevel, memory: AdaptiveQualityMemory = createAdaptiveQualityMemory()) {
    this.#level = level;
    this.#memory = memory;
  }

  /** The level the controller believes is active. */
  get level(): QualityLevel {
    return this.#level;
  }

  /**
   * True while a step up is still possible (level below `high`, none taken yet, and the next level
   * not one already stepped down from): the backend resolves GPU timestamps only then or while
   * profiling (§5.3).
   */
  get probing(): boolean {
    if (this.#memory.steppedUp) return false;
    const index = AUTO_QUALITY_LEVELS.indexOf(this.#level);
    if (index < 0) return false; // ultra: nothing above it the engine may pick
    const next = index + 1;
    return next < AUTO_QUALITY_LEVELS.length &&
      !this.#memory.steppedFrom.has(AUTO_QUALITY_LEVELS[next]);
  }

  /** Start over after start() or any Quality switch: warm-up, empty windows. */
  restart(level: QualityLevel): void {
    this.#level = level;
    this.#start = 0;
    this.#count = 0;
    this.#sum = 0;
    this.#headroomMs = 0;
    this.#warmup = ADAPTIVE_QUALITY_WARMUP_FRAMES;
  }

  /**
   * One worked Frame (ignored when `active` is false: autoQuality off or the page hidden). Returns
   * the level to switch to, or null; the caller switches and then calls {@link restart}.
   */
  frame(sample: Readonly<AdaptiveFrameSample>, active: boolean): QualityLevel | null {
    const intervalMs = sample.intervalMs;
    if (!active || !(intervalMs > 0) || intervalMs === Infinity) return null;
    if (this.#warmup > 0) {
      this.#warmup--;
      return null;
    }
    this.#push(sample);
    const down = this.#stepDown(sample);
    if (down !== null) return down;
    return this.#stepUp(sample);
  }

  #stepDown(sample: Readonly<AdaptiveFrameSample>): QualityLevel | null {
    if (this.#sum < ADAPTIVE_QUALITY_DOWN_WINDOW_MS || !sample.dynamicAtFloor) return null;
    const mean = this.#sum / this.#count;
    if (mean <= ADAPTIVE_QUALITY_DOWN_RATIO * sample.targetMs) return null;
    const index = QUALITY_LEVELS.indexOf(this.#level);
    const steppedFrom = this.#memory.steppedFrom;
    if (index <= 0 || steppedFrom.has(this.#level)) return null;
    steppedFrom.add(this.#level);
    this.lastMeanMs = mean;
    return QUALITY_LEVELS[index - 1];
  }

  #stepUp(sample: Readonly<AdaptiveFrameSample>): QualityLevel | null {
    if (!this.probing || sample.targetRelaxed) {
      this.#headroomMs = 0;
      return null;
    }
    const limit = ADAPTIVE_QUALITY_UP_RATIO * sample.targetMs;
    const gpuMs = sample.gpuMs;
    const workMs = sample.frameWorkMs;
    // NaN fails both comparisons: no GPU timing (or no Frame work) never steps up.
    const headroom = sample.dynamicAtCeiling && gpuMs <= limit && workMs <= limit;
    if (!headroom) {
      this.#headroomMs = 0;
      return null;
    }
    this.#headroomMs += sample.intervalMs;
    if (this.#headroomMs < ADAPTIVE_QUALITY_UP_HOLD_MS) return null;
    this.#memory.steppedUp = true;
    this.lastGpuMs = gpuMs;
    return AUTO_QUALITY_LEVELS[AUTO_QUALITY_LEVELS.indexOf(this.#level) + 1];
  }

  /** Adds a Frame and drops the oldest ones the 3 s window no longer needs. */
  #push(sample: Readonly<AdaptiveFrameSample>): void {
    const frameMs = sample.intervalMs;
    if (this.#count === RING_CAPACITY) this.#dropOldest();
    this.#ring[(this.#start + this.#count) % RING_CAPACITY] = frameMs;
    this.#count++;
    this.#sum += frameMs;
    while (
      this.#count > 1 && this.#sum - this.#ring[this.#start] >= ADAPTIVE_QUALITY_DOWN_WINDOW_MS
    ) {
      this.#dropOldest();
    }
  }

  #dropOldest(): void {
    this.#sum -= this.#ring[this.#start];
    this.#start = (this.#start + 1) % RING_CAPACITY;
    this.#count--;
  }
}
