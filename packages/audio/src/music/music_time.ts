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
  return {
    playing: false,
    bpm: 0,
    beatsPerBar: 4,
    beat: 0,
    bar: 0,
    beatInBar: 0,
    beatPhase: 0,
    section: null,
    intensity: 0,
    timeS: 0,
  };
}
