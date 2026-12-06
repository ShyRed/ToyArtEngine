/**
 * Section stems (AUD-06, M15 contract §5.3, §5.4): one looping buffer source per Music Layer that
 * has a stem in the section, all started on the section's first bar with a loop the section's
 * length, each through a cut gain into its layer's gain. Stems of inactive layers run muted, so a
 * layer that turns on is in phase. A section switch stops them on the boundary with a short fade.
 *
 * @module
 */

import { STEM_CUT_FADE_S } from "../audio_constants.ts";

/** One playing stem. */
interface Stem {
  readonly source: AudioBufferSourceNode;
  readonly cut: GainNode;
}

/** The stems of one section run, started together. */
export class StemSet {
  readonly #context: BaseAudioContext;
  readonly #stems: Stem[] = [];
  /** Audio time the stems start, s. */
  readonly startS: number;
  #stopS = Infinity;

  /** Creates the set; {@link add} schedules each stem at `startS`. */
  constructor(context: BaseAudioContext, startS: number) {
    this.#context = context;
    this.startS = startS;
  }

  /** Stems in the set. */
  get size(): number {
    return this.#stems.length;
  }

  /**
   * Starts `buffer` at {@link startS}, looping over `sectionS` seconds (`loopStart` 0, `loopEnd`
   * the section length), into `destination` (its layer gain). When {@link startS} has already
   * passed (a main-thread stall), the stem starts now at the offset it would have reached, so it
   * stays locked to the Music Clock.
   */
  add(buffer: AudioBuffer, sectionS: number, destination: AudioNode): void {
    const context = this.#context;
    const source = context.createBufferSource();
    const cut = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = sectionS;
    source.connect(cut).connect(destination);
    const now = context.currentTime;
    if (this.startS < now) source.start(now, (now - this.startS) % sectionS);
    else source.start(this.startS);
    source.onended = () => {
      source.disconnect();
      cut.disconnect();
    };
    this.#stems.push({ source, cut });
  }

  /**
   * Stops every stem at `atS` with the `STEM_CUT_FADE_S` fade ending there; stems that would not
   * have started by then never sound. An earlier stop wins over a later one.
   */
  stopAt(atS: number): void {
    if (atS >= this.#stopS) return;
    this.#stopS = atS;
    const now = this.#context.currentTime;
    for (const { source, cut } of this.#stems) {
      if (atS <= this.startS) {
        source.stop(0);
        continue;
      }
      const fadeFrom = Math.max(now, this.startS, atS - STEM_CUT_FADE_S);
      cut.gain.cancelScheduledValues(fadeFrom);
      cut.gain.setValueAtTime(1, fadeFrom);
      cut.gain.linearRampToValueAtTime(0, Math.max(atS, fadeFrom));
      source.stop(Math.max(atS, now));
    }
  }
}
