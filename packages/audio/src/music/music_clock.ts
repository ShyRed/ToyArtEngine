/**
 * The Music Clock (AUD-07, M15 contract §4.1, ADR 0099), pure: beats ↔ audio-clock seconds for
 * one piece of music, from a tempo map anchored on the audio clock. Beats count from the start of
 * the music (beat 0 at `startS`); section changes never reset the count. A looping score with
 * tempo changes uses {@link LoopingMusicClock}, which repeats the tempo map on every pass.
 *
 * @module
 */

import type { MusicTempoChange } from "@toyart/procgen";

/** Beats closer than this to a whole beat count as on it (float noise of the tempo map). */
const BEAT_EPSILON = 1e-9;

/** Beats ↔ audio-clock seconds for one piece of music. */
export class MusicClock {
  /** Audio time of beat 0, s. */
  readonly startS: number;
  /** Beats per bar (≥ 1). */
  readonly beatsPerBar: number;
  /** Start beat of each tempo segment (segment 0 starts at beat 0). */
  readonly #segmentBeats: Float64Array;
  /** Audio time of each segment's start beat, s. */
  readonly #segmentTimes: Float64Array;
  /** Seconds per beat in each segment. */
  readonly #secondsPerBeat: Float64Array;

  /**
   * `startS`: audio time of beat 0. `tempoChanges` are sorted by beat; beat 0 uses `bpm` (a change
   * at beat 0 or before replaces it, so a MIDI tempo map may list its first tempo either way).
   */
  constructor(
    startS: number,
    bpm: number,
    beatsPerBar: number,
    tempoChanges: readonly MusicTempoChange[] = [],
  ) {
    this.startS = startS;
    this.beatsPerBar = Math.max(1, Math.round(beatsPerBar));
    const beats: number[] = [0];
    const tempos: number[] = [bpm];
    for (const change of tempoChanges) {
      if (!(change.bpm > 0) || !Number.isFinite(change.beat)) continue;
      if (change.beat <= beats[beats.length - 1]) tempos[tempos.length - 1] = change.bpm;
      else {
        beats.push(change.beat);
        tempos.push(change.bpm);
      }
    }
    const count = beats.length;
    this.#segmentBeats = Float64Array.from(beats);
    this.#secondsPerBeat = Float64Array.from(tempos, (tempo) => 60 / tempo);
    this.#segmentTimes = new Float64Array(count);
    this.#segmentTimes[0] = startS;
    for (let i = 1; i < count; i++) {
      const span = beats[i] - beats[i - 1];
      this.#segmentTimes[i] = this.#segmentTimes[i - 1] + span * this.#secondsPerBeat[i - 1];
    }
  }

  /** Tempo at beat 0 (BPM). */
  get bpm(): number {
    return 60 / this.#secondsPerBeat[0];
  }

  /** Tempo at a beat (BPM). */
  bpmAt(beat: number): number {
    return 60 / this.#secondsPerBeat[this.#segmentOfBeat(beat)];
  }

  /** Audio time of a beat (beats ≥ 0; negative beats extrapolate the first tempo). */
  timeOf(beat: number): number {
    const segment = this.#segmentOfBeat(beat);
    return this.#segmentTimes[segment] +
      (beat - this.#segmentBeats[segment]) * this.#secondsPerBeat[segment];
  }

  /** Beat (fractional) at an audio time. */
  beatAt(timeS: number): number {
    const segment = this.#segmentOfTime(timeS);
    return this.#segmentBeats[segment] +
      (timeS - this.#segmentTimes[segment]) / this.#secondsPerBeat[segment];
  }

  /** The first bar boundary (beat index, a multiple of beatsPerBar) whose time ≥ `timeS`. */
  nextBarBeat(timeS: number): number {
    const bars = this.beatAt(timeS) / this.beatsPerBar;
    return Math.ceil(bars - BEAT_EPSILON) * this.beatsPerBar;
  }

  /** The first whole beat whose time ≥ `timeS`. */
  nextBeat(timeS: number): number {
    return Math.ceil(this.beatAt(timeS) - BEAT_EPSILON);
  }

  /** The last segment starting at or before `beat` (0 for negative beats). */
  #segmentOfBeat(beat: number): number {
    const beats = this.#segmentBeats;
    let segment = 0;
    while (segment + 1 < beats.length && beats[segment + 1] <= beat) segment++;
    return segment;
  }

  /** The last segment starting at or before `timeS`. */
  #segmentOfTime(timeS: number): number {
    const times = this.#segmentTimes;
    let segment = 0;
    while (segment + 1 < times.length && times[segment + 1] <= timeS) segment++;
    return segment;
  }
}

/**
 * A Music Clock whose tempo map repeats every `periodBeats` beats: a score with tempo changes
 * whose section chain returns to its start section (a looping MIDI file) plays its tempo changes
 * again on every pass. Beat `b` has the tempo of beat `b mod periodBeats`; beats keep counting.
 * (A subclass, so the clocks of every other score keep the plain code path.)
 */
export class LoopingMusicClock extends MusicClock {
  /** Beats of one pass of the tempo map. */
  readonly periodBeats: number;
  /** Seconds of one pass. */
  readonly #periodS: number;

  /** As {@link MusicClock}; tempo changes at or after `periodBeats` (> 0) are ignored. */
  constructor(
    startS: number,
    bpm: number,
    beatsPerBar: number,
    tempoChanges: readonly MusicTempoChange[],
    periodBeats: number,
  ) {
    super(startS, bpm, beatsPerBar, tempoChanges.filter((change) => change.beat < periodBeats));
    this.periodBeats = periodBeats;
    this.#periodS = super.timeOf(periodBeats) - startS;
  }

  override bpmAt(beat: number): number {
    return super.bpmAt(beat - this.#passesAt(beat) * this.periodBeats);
  }

  override timeOf(beat: number): number {
    const passes = this.#passesAt(beat);
    return super.timeOf(beat - passes * this.periodBeats) + passes * this.#periodS;
  }

  override beatAt(timeS: number): number {
    const passes = timeS <= this.startS ? 0 : Math.floor((timeS - this.startS) / this.#periodS);
    return super.beatAt(timeS - passes * this.#periodS) + passes * this.periodBeats;
  }

  /** Whole passes before `beat` (0 for negative beats). */
  #passesAt(beat: number): number {
    return beat <= 0 ? 0 : Math.floor(beat / this.periodBeats);
  }
}

/** A clock for `score`'s tempo map, repeating every `periodBeats` when that is above 0. */
export function scoreClock(
  startS: number,
  score: {
    readonly bpm: number;
    readonly beatsPerBar: number;
    readonly tempoChanges?: readonly MusicTempoChange[];
  },
  periodBeats: number,
): MusicClock {
  return periodBeats > 0 && score.tempoChanges !== undefined
    ? new LoopingMusicClock(startS, score.bpm, score.beatsPerBar, score.tempoChanges, periodBeats)
    : new MusicClock(startS, score.bpm, score.beatsPerBar, score.tempoChanges);
}
