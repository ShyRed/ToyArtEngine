/**
 * The `musicTime` Resource (AUD-07, M15 contract §4.2): the music position for gameplay feel,
 * written once per Frame in phase `input`. Eager (types and the empty snapshot only).
 *
 * @module
 */

/** The music position for gameplay feel, mutated in place once per Frame (phase `input`). */
export interface MusicTime {
  playing: boolean;
  bpm: number;
  beatsPerBar: number;
  /** Fractional beats since the music started, at the heard time; 0 when not playing. */
  beat: number;
  /** Bar index (0-based). */
  bar: number;
  /** Beat in the bar (0-based). */
  beatInBar: number;
  /** Position inside the current beat, 0..1. */
  beatPhase: number;
  /** Heard Music Section name; null for tracks and when silent. */
  section: string | null;
  /** The current intensity target (0..1). */
  intensity: number;
  /** Audio-clock time this snapshot describes (the heard time), s. */
  timeS: number;
}

/** Resource name of {@link MusicTime}. */
export const MUSIC_TIME_RESOURCE = "musicTime";

/** A silent snapshot: what `musicTime` holds headless and while no music plays. */
export function createMusicTime(): MusicTime {
  // Fractional seeds, zeroed below, give the fractional fields a double representation from the
  // start: a field that starts as a small integer and later holds fractions can make V8 box every
  // per-Frame write into a fresh heap number (PERF-05).
  const time: MusicTime = {
    playing: false,
    bpm: 0.5,
    beatsPerBar: 4,
    beat: 0.5,
    bar: 0,
    beatInBar: 0,
    beatPhase: 0.5,
    section: null,
    intensity: 0.5,
    timeS: 0.5,
  };
  time.bpm = 0;
  time.beat = 0;
  time.beatPhase = 0;
  time.intensity = 0;
  time.timeS = 0;
  return time;
}
