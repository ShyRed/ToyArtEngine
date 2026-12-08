/**
 * Time (CORE-05, CORE-06): what Tick and frame Systems see, the `time` Resource, and Tick timers.
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";

/** Time as seen by Tick-phase Systems. */
export interface TickTime {
  /** Always the fixed step: 1 / tickRate seconds, regardless of time scale. */
  readonly delta: number;
  readonly fixedDelta: number;
  /** 0-based index of the Tick being simulated (= Ticks completed before it). */
  readonly tick: number;
  /** Simulated seconds at the start of this Tick: tick * fixedDelta. */
  readonly elapsed: number;
}
/** Time as seen by frame-phase Systems. */
export interface FrameTime {
  /** Simulated seconds advanced this Frame: realDelta * scale (0 while paused). During step(n): n * fixedDelta. */
  readonly delta: number;
  /** Unscaled real seconds since the previous Frame (0 during step). */
  readonly realDelta: number;
  /** 0..1 interpolation between the previous and the latest Tick. 1 during step(n)'s frame phases. */
  readonly alpha: number;
  /** Frames run since start. */
  readonly frame: number;
  /** Ticks completed since start. */
  readonly tick: number;
  /** Seconds per Tick: 1 / tickRate. */
  readonly fixedDelta: number;
  /** tick * fixedDelta. */
  readonly elapsed: number;
  /** Time scale (0..4); see TimeControl.setScale. */
  readonly scale: number;
  /** True while paused: no Ticks accumulate. */
  readonly paused: boolean;
}
/** Resource "time" and game.time: read everything, control scale and pause. */
export interface TimeControl extends FrameTime {
  /** Ticks per simulated second (default 60). */
  readonly tickRate: number;
  /** Total Ticks dropped by the catch-up cap. */
  readonly droppedTicks: number;
  /** 0..4 inclusive. NaN or out of range throws TAE1106. Takes effect at the next Frame's accumulation. */
  setScale(scale: number): void;
  /** No Ticks accumulate; Frames still run (input, frame phases). step() still works. */
  pause(): void;
  /** Accumulate Ticks again from the next Frame. */
  resume(): void;
  /**
   * Stop Ticks until the returned release() is called; Frames keep running (input, frame phases,
   * render). Holds stack: Ticks resume only when every hold is released. Holds are separate from
   * pause(): a paused Game stays paused after the last release, and resume() does not lift a hold.
   * On the last release the Tick accumulator is cleared, so no catch-up burst follows. step() ignores
   * holds (tests and automation drive Ticks explicitly). Calling release() twice is a no-op.
   * `reason` is a short label for logs and automation ("level:level.shelf-one"). M04 §4.6.
   */
  hold(reason: string): () => void;
  /** Reasons of the active holds, oldest first; [] when none. Allocation-free to read. */
  readonly holds: readonly string[];
  /**
   * Since M18 (A11Y-07, §13.6): the Game Speed assist, 0.5..1 (TAE1116 outside), default 1. It
   * multiplies the time scale (effective scale = `scale × assistScale`) from the next Frame; the
   * settings applier sets it from `accessibility.gameSpeed` while the Game is offline only.
   */
  assistScale: number;
}

/** Smallest `time.assistScale` (Game Speed 50 %). */
export const MIN_ASSIST_SCALE = 0.5;

/** Absorbs float error in `seconds * tickRate` (0.5 s at 60 Hz is 30 Ticks, not 31). */
const TIMER_EPSILON = 1e-9;

/** Tick-based timers stored in `field.tick()` fields; they survive serialization. */
export const timer: {
  /** End Tick for a timer started now that lasts `seconds`: tick + ceil(seconds * tickRate - 1e-9). */
  start(time: TickTime | FrameTime, seconds: number): number;
  /** True once the end Tick is reached (endTick -1 = never started = false). */
  done(time: TickTime | FrameTime, endTick: number): boolean;
  /** Seconds left, 0 when done. */
  remaining(time: TickTime | FrameTime, endTick: number): number;
  /**
   * Whole Ticks inside an inclusive tolerance window: floor(seconds / fixedDelta + 1e-9).
   * Two events k Ticks apart are "within" the window when k <= windowTicks. At 60 Hz: 0.1 s -> 6,
   * 0.12 s -> 7, 0 -> 0. Negative or NaN seconds -> 0. Use it for tolerances (coyote time, jump
   * buffer, pressedWithin); use start() for durations.
   */
  windowTicks(time: TickTime | FrameTime, seconds: number): number;
} = {
  start(time, seconds) {
    // Negative or NaN durations end at once (the current Tick).
    const ticks = seconds > 0 ? Math.ceil(seconds / time.fixedDelta - TIMER_EPSILON) : 0;
    return time.tick + Math.max(0, ticks);
  },
  done(time, endTick) {
    return endTick >= 0 && time.tick >= endTick;
  },
  remaining(time, endTick) {
    if (endTick < 0 || time.tick >= endTick) return 0;
    return (endTick - time.tick) * time.fixedDelta;
  },
  windowTicks(time, seconds) {
    // `seconds > 0` is false for NaN too, so negative and NaN windows are empty.
    return seconds > 0 ? Math.floor(seconds / time.fixedDelta + TIMER_EPSILON) : 0;
  },
};

/** Largest time scale `setScale` accepts. */
export const MAX_TIME_SCALE = 4;

/**
 * Internal: the Simulation's clock. It is the `time` Resource (a {@link TimeControl}) and the
 * FrameTime frame-phase Systems see; `tickTime` is the TickTime Tick-phase Systems see.
 *
 * Values derived from others (`delta`, `elapsed`, the TickTime view) are getters, so advancing the
 * clock only stores integers and the real Frame delta. That keeps the loop allocation-free even
 * before V8 optimizes it (unoptimized code boxes every computed float it stores).
 */
export class SimulationClock implements TimeControl {
  readonly tickRate: number;
  readonly fixedDelta: number;
  realDelta = 0;
  alpha = 0;
  frame = 0;
  tick = 0;
  scale = 1;
  paused = false;
  droppedTicks = 0;
  #assistScale = 1;
  /** The TickTime view: `delta` is always fixedDelta; `tick` is the Tick being simulated. */
  readonly tickTime: TickTime;
  /** Reasons of the active Tick holds, oldest first (M04 §4.6). */
  readonly #holds: string[] = [];
  /** One object per active hold, aligned with #holds. */
  readonly #holdTokens: { readonly reason: string }[] = [];
  /** True after the last hold was released until the Loop clears its accumulator (M04 §4.6). */
  #accumulatorClearPending = false;
  /** Ticks of the current step() Frame, or -1 in an advance() Frame. */
  #stepTicks = 0;
  /** Scaled delta of the current advance() Frame (0 while paused). */
  #advanceDelta = 0;

  constructor(tickRate: number) {
    this.tickRate = tickRate;
    this.fixedDelta = 1 / tickRate;
    this.tickTime = new TickTimeView(this);
  }

  /** Simulated seconds advanced this Frame: n * fixedDelta during step(n), else realDelta * scale (0 while paused). */
  get delta(): number {
    return this.#stepTicks >= 0 ? this.#stepTicks * this.fixedDelta : this.#advanceDelta;
  }

  get elapsed(): number {
    return this.tick * this.fixedDelta;
  }

  setScale(scale: number): void {
    if (typeof scale !== "number" || !(scale >= 0 && scale <= MAX_TIME_SCALE)) {
      throw coreErrors.timeScaleOutOfRange({ scale });
    }
    this.scale = scale;
  }

  get assistScale(): number {
    return this.#assistScale;
  }

  set assistScale(scale: number) {
    if (typeof scale !== "number" || !(scale >= MIN_ASSIST_SCALE && scale <= 1)) {
      throw coreErrors.assistScaleOutOfRange({ scale });
    }
    this.#assistScale = scale;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  get holds(): readonly string[] {
    return this.#holds;
  }

  /** True while at least one Tick hold is active. */
  get held(): boolean {
    return this.#holds.length > 0;
  }

  hold(reason: string): () => void {
    // One token per hold, so two holds with the same reason release independently.
    const token = { reason: String(reason) };
    this.#holdTokens.push(token);
    this.#holds.push(token.reason);
    return () => {
      const index = this.#holdTokens.indexOf(token);
      if (index < 0) return; // released twice: a no-op
      this.#holdTokens.splice(index, 1);
      this.#holds.splice(index, 1);
      if (this.#holds.length === 0) this.#accumulatorClearPending = true;
    };
  }

  /**
   * True once after the last hold was released: the Loop then clears its Tick accumulator before
   * the next accumulation, so no catch-up burst follows a hold.
   */
  takeAccumulatorClear(): boolean {
    if (!this.#accumulatorClearPending) return false;
    this.#accumulatorClearPending = false;
    return true;
  }

  /** Start a step(ticks) Frame: delta = ticks * fixedDelta, realDelta 0. */
  beginStepFrame(ticks: number): void {
    this.frame += 1;
    this.realDelta = 0;
    this.#stepTicks = ticks;
  }

  /** Start an advance() Frame: delta = paused ? 0 : realDelta * scale. */
  beginAdvanceFrame(realDelta: number, scale: number): void {
    this.frame += 1;
    this.realDelta = realDelta;
    this.#stepTicks = -1;
    this.#advanceDelta = this.paused ? 0 : realDelta * scale;
  }
}

/** The TickTime Tick-phase Systems see: a live view of the clock (Tick index = Ticks completed). */
class TickTimeView implements TickTime {
  readonly #clock: SimulationClock;
  readonly delta: number;
  readonly fixedDelta: number;

  constructor(clock: SimulationClock) {
    this.#clock = clock;
    this.delta = clock.fixedDelta;
    this.fixedDelta = clock.fixedDelta;
  }

  get tick(): number {
    return this.#clock.tick;
  }

  get elapsed(): number {
    return this.#clock.elapsed;
  }
}
