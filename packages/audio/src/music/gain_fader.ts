/**
 * Equal-power gain fades on one `AudioParam` (M15 contract §5.2, §9.2): Music Layer fades and score
 * crossfades. Fades use two preallocated 64-point curves (M14 §8); the fader remembers its last
 * fade, so a fade that starts while another runs begins from the level reached there instead of
 * overlapping it (`setValueCurveAtTime` may not overlap another event).
 *
 * @module
 */

import { CROSSFADE_CURVE_POINTS } from "../audio_constants.ts";

/** Equal-power fade-in: sin(t·π/2). */
const FADE_IN_CURVE = Float32Array.from(
  { length: CROSSFADE_CURVE_POINTS },
  (_, i) => Math.sin((i / (CROSSFADE_CURVE_POINTS - 1)) * Math.PI / 2),
);
/** Equal-power fade-out: cos(t·π/2). */
const FADE_OUT_CURVE = Float32Array.from(
  { length: CROSSFADE_CURVE_POINTS },
  (_, i) => Math.cos((i / (CROSSFADE_CURVE_POINTS - 1)) * Math.PI / 2),
);
/** A fade that interrupts a running one starts this much after the cut, s (no overlap). */
const INTERRUPT_GAP_S = 0.001;

/** One gain param driven by set levels and equal-power fades. */
export class GainFader {
  readonly #param: AudioParam;
  readonly #clock: { readonly currentTime: number };
  #from = 0;
  #to = 0;
  #start = 0;
  #end = 0;

  /** `param` is a gain param of the context `clock` that starts at `initial`. */
  constructor(param: AudioParam, clock: { readonly currentTime: number }, initial = 0) {
    this.#param = param;
    this.#clock = clock;
    this.#from = initial;
    this.#to = initial;
    param.value = initial;
  }

  /** The level the fader's automation reaches at audio time `timeS`. */
  levelAt(timeS: number): number {
    if (timeS >= this.#end) return this.#to;
    if (timeS <= this.#start) return this.#from;
    const phase = (timeS - this.#start) / (this.#end - this.#start) * (Math.PI / 2);
    return this.#to >= this.#from
      ? this.#from + (this.#to - this.#from) * Math.sin(phase)
      : this.#to + (this.#from - this.#to) * Math.cos(phase);
  }

  /** The audio time the last fade ends (0 before any fade). */
  get fadeEndS(): number {
    return this.#end;
  }

  /** Jumps to `level` at `atS` (drops later automation). */
  set(level: number, atS: number): void {
    this.#param.cancelScheduledValues(atS);
    this.#param.setValueAtTime(level, atS);
    this.#from = level;
    this.#to = level;
    this.#start = atS;
    this.#end = atS;
  }

  /**
   * An equal-power fade to `level` (0 or 1, or any level for crossfades) from `atS` over
   * `durationS`; a zero duration jumps. Returns the time the fade starts (`atS`, or 1 ms later when
   * it interrupts a running fade).
   */
  fade(level: number, atS: number, durationS: number): number {
    const from = this.levelAt(atS);
    if (!(durationS > 0)) {
      this.set(level, atS);
      return atS;
    }
    const param = this.#param;
    let start = atS;
    if (atS > this.#start && atS < this.#end) {
      // A fade is running at `atS`: cut it there and start after the held value.
      if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(atS);
      else this.#holdWithoutCancelAndHold(atS, from);
      start = atS + INTERRUPT_GAP_S;
    } else param.cancelScheduledValues(atS);
    param.setValueCurveAtTime(curveBetween(from, level), start, durationS);
    this.#from = from;
    this.#to = level;
    this.#start = start;
    this.#end = start + durationS;
    return start;
  }

  /**
   * The fallback for browsers without `cancelAndHoldAtTime`: `cancelScheduledValues` removes the
   * whole running curve (the param would drop to its pre-fade level), so the part from now to
   * `atS` is rebuilt as a ramp from the level reached now to `from`.
   */
  #holdWithoutCancelAndHold(atS: number, from: number): void {
    const param = this.#param;
    const now = Math.max(this.#start, Math.min(this.#clock.currentTime, atS));
    const levelNow = this.levelAt(now);
    param.cancelScheduledValues(this.#start);
    param.setValueAtTime(levelNow, now);
    if (atS > now) param.linearRampToValueAtTime(from, atS);
  }
}

/** The equal-power curve from `from` to `to` (the shared curves for 0 → 1 and 1 → 0). */
function curveBetween(from: number, to: number): Float32Array {
  if (from === 0 && to === 1) return FADE_IN_CURVE;
  if (from === 1 && to === 0) return FADE_OUT_CURVE;
  if (to >= from) return FADE_IN_CURVE.map((value) => from + (to - from) * value);
  return FADE_OUT_CURVE.map((value) => to + (from - to) * value);
}
