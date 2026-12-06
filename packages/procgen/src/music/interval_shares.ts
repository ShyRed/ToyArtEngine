/**
 * Melody interval shares (M15 contract §7.3 Melody): classifies lead intervals as stepwise,
 * thirds or leaps and steers the next interval's class so the song's shares stay close to the
 * style's.
 *
 * @module
 */

import type { SeededRandom } from "../../../core/src/random/seeded_random.ts";
import {
  INTERVAL_SHARE_SLACK,
  STEP_MAX_SEMITONES,
  THIRD_MAX_SEMITONES,
} from "./music_constants.ts";
import type { MusicStyle } from "./music_types.ts";

/** 0 stepwise (≤ 2 semitones), 1 a third (3–4), 2 a leap (5 and more). */
export type IntervalClass = 0 | 1 | 2;

/** The class of an interval of `semitones` (either direction). */
export function intervalClass(semitones: number): IntervalClass {
  const size = Math.abs(semitones);
  if (size <= STEP_MAX_SEMITONES) return 0;
  if (size <= THIRD_MAX_SEMITONES) return 1;
  return 2;
}

/** Fewest recorded intervals before the shares are steered. */
const STEER_AFTER = 4;

/** Running interval counts of one song's lead, steered towards the style's shares. */
export class IntervalShares {
  readonly #targets: readonly number[];
  readonly #counts = [0, 0, 0];
  #total = 0;

  /** Targets from the style's `melody.stepwise`, `thirds` and `leaps`. */
  constructor(melody: MusicStyle["melody"]) {
    this.#targets = [melody.stepwise, melody.thirds, melody.leaps];
  }

  /** Counts one interval of the lead. */
  record(semitones: number): void {
    this.#counts[intervalClass(semitones)]++;
    this.#total++;
  }

  /**
   * The class the next interval should take: drawn by the style's shares (one draw, always), or,
   * when a class's running share is more than `INTERVAL_SHARE_SLACK` away from its target, the
   * class furthest below its target.
   */
  next(random: SeededRandom): IntervalClass {
    const drawn = random.weightedIndex(this.#targets) as IntervalClass;
    if (this.#total < STEER_AFTER) return drawn;
    let most: IntervalClass = drawn;
    let mostNeed = 0;
    let off = false;
    for (let c = 0; c < 3; c++) {
      const need = this.#targets[c] - this.#counts[c] / this.#total;
      if (Math.abs(need) > INTERVAL_SHARE_SLACK) off = true;
      if (need > mostNeed) {
        mostNeed = need;
        most = c as IntervalClass;
      }
    }
    return off ? most : drawn;
  }
}
