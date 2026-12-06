/**
 * Types of the MIDI loader (AST-06, M15 contract §8.3): a parsed Standard MIDI File and the options
 * that turn it into a Music Score.
 *
 * @module
 */

/** Most sections of a Music Score (M15 §3.2). */
export const MIDI_MAX_SECTIONS = 32;
/** Longest Music Section, bars (M15 §3.1). */
export const MIDI_MAX_SECTION_BARS = 256;
/** Longest MIDI file, bars: every section of a score at its longest (TAE9811 beyond). */
export const MIDI_MAX_BARS = MIDI_MAX_SECTIONS * MIDI_MAX_SECTION_BARS;

/** One note of a MIDI file, in ticks. */
export interface MidiNote {
  readonly tick: number;
  readonly durationTicks: number;
  /** 0..15 (MIDI channel 10 is 9). */
  readonly channel: number;
  readonly note: number;
  /** 1..127. */
  readonly velocity: number;
  /** Program (0..127) active on the channel at the note's start. */
  readonly program: number;
}

/** A tempo at a tick. */
export interface MidiTempo {
  readonly tick: number;
  readonly bpm: number;
}

/** A parsed Standard MIDI File (a MIDI Song). */
export interface MidiSong {
  readonly format: 0 | 1;
  /** Ticks per quarter note. */
  readonly ppq: number;
  /** Sorted; a 120 BPM entry at tick 0 when the file has none. */
  readonly tempos: readonly MidiTempo[];
  /** From the first time signature (default 4). */
  readonly beatsPerBar: number;
  /** Sorted by tick, then channel, then note. */
  readonly notes: readonly MidiNote[];
  readonly lengthTicks: number;
}

/** Options of `midiToScore` (and of `game.audio.music.playMidi`). */
export interface MidiScoreOptions {
  /** Score name; default "midi:<id>" or "midi". */
  readonly name?: string;
  /** Channel (0..15) → Toy Instrument, overriding the General MIDI mapping. */
  readonly instruments?: Readonly<Partial<Record<number, string>>>;
  /** Channel → Music Layer name; default every channel in "base". */
  readonly layers?: Readonly<Partial<Record<number, string>>>;
  /** Default true: the one section loops. */
  readonly loop?: boolean;
}
