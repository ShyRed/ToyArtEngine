/**
 * Where the Ticks of a Frame lie on the clock (M09 contract §10.7, NET-13).
 *
 * The fixed-step loop runs the Ticks the accumulated time owes: the previous Frame's leftover
 * (`alpha × fixedDelta`) plus this Frame's real time, at most `maxCatchUpTicks` of them (the rest
 * is dropped). The last Tick that runs ends at the Frame's time minus the new leftover, and every
 * Tick before it one `fixedDelta` earlier. `net.interpolate` shows Remote Copies at those times,
 * so a copy advances exactly one Tick of server time per Tick, whatever the Frame timing.
 * Anchoring the first Tick at the Frame's time instead (and each later Tick one step after it)
 * shows a copy up to a whole Frame ahead after a multi-Tick Frame, and it moves back on the next.
 *
 * The Frame's time itself ({@link followServerClock}) advances by the Frame's real time, the clock
 * the Ticks are counted on, and follows the estimated server clock only gradually: the estimate
 * is read with `Date.now()` at a moment that varies inside the Frame, and a Pong can move its
 * offset forward at once, both of which would make copies stutter.
 *
 * Internal module.
 *
 * @module
 */

/** The Frame time `net.clock` reads (core `FrameTime`). */
export interface FrameTiming {
  /** Unscaled real seconds since the previous Frame (0 during `step(n)`). */
  readonly realDelta: number;
  /** The previous Frame's leftover, in Ticks (0..1; 1 after `step(n)`, which leaves none). */
  readonly alpha: number;
  readonly scale: number;
  readonly paused: boolean;
  /** Seconds per Tick. */
  readonly fixedDelta: number;
}

/** Share of the gap to the estimated server clock the Frame's time closes per Frame (TUNED). */
export const SERVER_CLOCK_FOLLOW = 0.1;
/** A gap to the estimated server clock beyond this (ms) is closed at once (TUNED). */
export const SERVER_CLOCK_SNAP_MS = 250;

/**
 * The server time of this Frame: the previous Frame's plus `realDelta`, moved
 * {@link SERVER_CLOCK_FOLLOW} of the way to `estimateMs` (the realtime client's
 * `clock.serverNow()`), never backwards. The first Frame (`previousMs` NaN), `step(n)` (no real
 * time) and a gap beyond {@link SERVER_CLOCK_SNAP_MS} take the estimate as it is.
 */
export function followServerClock(
  previousMs: number,
  realDeltaSeconds: number,
  estimateMs: number,
): number {
  if (Number.isNaN(previousMs) || realDeltaSeconds <= 0) return estimateMs;
  const predicted = previousMs + realDeltaSeconds * 1000;
  const gap = estimateMs - predicted;
  if (Math.abs(gap) > SERVER_CLOCK_SNAP_MS) return Math.max(previousMs, estimateMs);
  return Math.max(previousMs, predicted + gap * SERVER_CLOCK_FOLLOW);
}

/** Absorbs float error in the owed time, as the core loop does. */
const OWED_EPSILON = 1e-9;

/**
 * Milliseconds from the Frame's clock reading to the end of the Frame's first Tick (zero or
 * negative). Tick `i` of the Frame ends `i × fixedDelta` after it. `step(n)` (no real time), a
 * pause and a Frame that owes no Tick anchor the first Tick at the Frame's time.
 */
export function firstTickOffsetMs(time: FrameTiming, maxCatchUpTicks: number): number {
  if (time.realDelta <= 0 || time.paused) return 0;
  const fixedDelta = time.fixedDelta;
  // alpha is below 1 after every Frame of the loop; 1 only after step(n), which empties the
  // accumulator.
  const before = time.alpha >= 1 ? 0 : time.alpha * fixedDelta;
  const owed = before + time.realDelta * time.scale;
  const due = Math.floor((owed + OWED_EPSILON) / fixedDelta);
  const ticks = Math.min(due, maxCatchUpTicks);
  if (ticks <= 0) return 0;
  const leftover = Math.max(0, owed - due * fixedDelta);
  return -(leftover + (ticks - 1) * fixedDelta) * 1000;
}
