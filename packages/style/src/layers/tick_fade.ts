/**
 * Tick-counted easing for style transitions and layer fades (M03 contract §4.4, invariant U4).
 *
 * A fade lasts `round(durationS / fixedDelta)` Ticks, counted from the first `style.evaluate`
 * after it was created, so it replays identically headless and in a browser. Allocation-free: the
 * eased value is written to a field instead of being returned.
 *
 * @module
 */

import { curveIO, easeCurveIO, type EaseName } from "@toyart/core";

/** What a fade reads from the Tick time (`ctx.time` is one). Passed as an object: see blend_vectors.ts. */
export interface TickClock {
  readonly fixedDelta: number;
}

/** One running fade. */
export class TickFade {
  /** Seconds as given (>= 0). */
  readonly durationS: number;
  readonly ease: EaseName;
  /** Total Ticks; -1 until the first {@link advance} knows the fixed delta. */
  ticks = -1;
  /** Ticks advanced so far. */
  tick = 0;
  /** Element 0: `ease(tick / ticks)`, 1 when done; overshooting curves leave 0..1 on purpose.
   *  A typed array, so the per-Tick write never boxes a double. */
  readonly eased: Float64Array = new Float64Array(1);
  /** True once the last Tick ran. */
  done = false;

  constructor(durationS: number, ease: EaseName) {
    this.durationS = durationS;
    this.ease = ease;
  }

  /** One Tick. A duration of 0 Ticks finishes at the first call. */
  advance(time: TickClock): void {
    if (this.done) return;
    if (this.ticks < 0) this.ticks = Math.max(0, Math.round(this.durationS / time.fixedDelta));
    this.tick++;
    if (this.tick >= this.ticks) {
      this.eased[0] = 1;
      this.done = true;
      return;
    }
    curveIO[0] = this.tick / this.ticks;
    easeCurveIO(this.ease);
    this.eased[0] = curveIO[1];
  }
}
