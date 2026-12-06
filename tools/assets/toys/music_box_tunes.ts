/**
 * The two MIDI tunes of the sandbox music box (M15 §12.1), original melodies written in code and
 * encoded with `midi_encode.ts`:
 *
 * - `shop-tune.mid` (format 1, 8 bars of 4/4 at 108 BPM): a music box melody (General MIDI program
 *   10), a bass line (program 32) and a felt drum groove on channel 10 (index 9), so its notes map
 *   to `musicBox`, `bass` and `feltDrums`.
 * - `music-box-waltz.mid` (format 0, 12 bars of 3/4): a music box melody over a marimba (program
 *   12) oom-pah-pah, at 88 BPM with a tempo change to 76 BPM at bar 9.
 *
 * Same code, same bytes. `music_box_content.ts` writes them with their sidecars.
 *
 * @module
 */

import { encodeMidi, type MidiEncodeNote } from "./midi_encode.ts";

/** Ticks per quarter note of the shop tune. */
export const SHOP_TUNE_PPQ = 480;
/** Tempo of the shop tune, BPM. */
export const SHOP_TUNE_BPM = 108;
/** Bars of the shop tune (4/4). */
export const SHOP_TUNE_BARS = 8;
/** General MIDI programs of the shop tune: music box melody and acoustic bass. */
export const SHOP_TUNE_PROGRAMS = { melody: 10, bass: 32 } as const;
/** The General MIDI drum channel (MIDI channel 10). */
export const DRUM_CHANNEL = 9;

/** Ticks per quarter note of the waltz. */
export const WALTZ_PPQ = 96;
/** Tempo of the waltz's first eight bars, BPM. */
export const WALTZ_BPM = 88;
/** Tempo from {@link WALTZ_SLOW_BAR} on, BPM. */
export const WALTZ_SLOW_BPM = 76;
/** First bar (0-based) of the slower tempo. */
export const WALTZ_SLOW_BAR = 8;
/** Bars of the waltz (3/4). */
export const WALTZ_BARS = 12;
/** General MIDI programs of the waltz: music box melody and marimba accompaniment. */
export const WALTZ_PROGRAMS = { melody: 10, accompaniment: 12 } as const;

/** MIDI note of C5, the reference of the melody rows. */
const C5 = 72;
/** General MIDI percussion keys of the shop tune's groove. */
const KICK = 36;
const SNARE = 38;
const CLOSED_HAT = 42;

/**
 * Shop tune melody in eighth notes, semitones above C5 (null = rest; a note rings through the
 * rests after it). One row per bar.
 */
const SHOP_MELODY: readonly (readonly (number | null)[])[] = [
  [7, 9, 12, 9, 7, 4, 5, 7],
  [9, null, 7, 5, 4, null, 2, null],
  [4, 5, 7, 12, 11, 9, 7, 5],
  [4, null, 2, 0, 2, null, null, null],
  [7, 9, 12, 14, 12, 9, 7, 9],
  [11, null, 9, 7, 5, null, 4, null],
  [2, 4, 5, 9, 7, 5, 4, 2],
  [0, null, 7, null, 0, null, null, null],
];

/** Shop tune bass roots per bar (C, F, A, G, C, F, G, C), MIDI notes. */
const SHOP_BASS_ROOTS: readonly number[] = [48, 53, 45, 43, 48, 53, 43, 48];

/** Waltz melody per bar: [semitones above C5, length in quarter notes]. */
const WALTZ_MELODY: readonly (readonly (readonly [number, number])[])[] = [
  [[5, 2], [9, 1]],
  [[12, 2], [10, 1]],
  [[9, 1], [7, 1], [5, 1]],
  [[7, 3]],
  [[9, 2], [10, 1]],
  [[12, 1], [14, 1], [12, 1]],
  [[10, 1], [9, 1], [7, 1]],
  [[5, 3]],
  [[12, 2], [17, 1]],
  [[16, 1], [14, 1], [12, 1]],
  [[10, 2], [7, 1]],
  [[5, 3]],
];

/** Waltz chords per bar: the low root on beat 1 and the two chord tones on beats 2 and 3. */
const WALTZ_CHORDS: readonly { readonly root: number; readonly tones: readonly number[] }[] =
  (() => {
    const f = { root: 53, tones: [57, 60] };
    const c7 = { root: 48, tones: [55, 58] };
    const bb = { root: 46, tones: [58, 62] };
    return [f, c7, f, c7, f, bb, c7, f, f, c7, c7, f];
  })();

/** The shop tune's melody notes: eighth notes that ring through the rests after them. */
function shopMelody(): MidiEncodeNote[] {
  const eighth = SHOP_TUNE_PPQ / 2;
  const notes: MidiEncodeNote[] = [];
  SHOP_MELODY.forEach((row, bar) => {
    row.forEach((semitones, step) => {
      if (semitones === null) return;
      let length = 1;
      while (step + length < row.length && row[step + length] === null) length++;
      notes.push({
        tick: (bar * 8 + step) * eighth,
        durationTicks: length * eighth - 10,
        note: C5 + semitones,
        velocity: step % 2 === 0 ? 96 : 80,
      });
    });
  });
  return notes;
}

/** The shop tune's bass: the root on beat 1, the fifth on beat 3. */
function shopBass(): MidiEncodeNote[] {
  const quarter = SHOP_TUNE_PPQ;
  return SHOP_BASS_ROOTS.flatMap((root, bar) => [
    { tick: bar * 4 * quarter, durationTicks: 2 * quarter - 20, note: root, velocity: 100 },
    {
      tick: (bar * 4 + 2) * quarter,
      durationTicks: 2 * quarter - 20,
      note: root + 7,
      velocity: 88,
    },
  ]);
}

/** The shop tune's groove: kick on 1 and 3, snare on 2 and 4, a closed hat on every eighth. */
function shopDrums(): MidiEncodeNote[] {
  const eighth = SHOP_TUNE_PPQ / 2;
  const notes: MidiEncodeNote[] = [];
  for (let step = 0; step < SHOP_TUNE_BARS * 8; step++) {
    const tick = step * eighth;
    if (step % 4 === 0) notes.push({ tick, durationTicks: 60, note: KICK, velocity: 110 });
    if (step % 4 === 2) notes.push({ tick, durationTicks: 60, note: SNARE, velocity: 96 });
    notes.push({ tick, durationTicks: 60, note: CLOSED_HAT, velocity: step % 2 === 0 ? 70 : 54 });
  }
  return notes;
}

/** `shop-tune.mid`: format 1 with a conductor track and three instrument tracks. */
export function shopTuneMidi(): Uint8Array {
  return encodeMidi({
    format: 1,
    ppq: SHOP_TUNE_PPQ,
    tempos: [{ tick: 0, bpm: SHOP_TUNE_BPM }],
    timeSignatures: [{ numerator: 4, denominator: 4 }],
    lengthTicks: SHOP_TUNE_BARS * 4 * SHOP_TUNE_PPQ,
    tracks: [
      { name: "Music box", channel: 0, program: SHOP_TUNE_PROGRAMS.melody, notes: shopMelody() },
      { name: "Bass", channel: 1, program: SHOP_TUNE_PROGRAMS.bass, notes: shopBass() },
      { name: "Drums", channel: DRUM_CHANNEL, notes: shopDrums() },
    ],
  });
}

/** The waltz melody notes. */
function waltzMelody(): MidiEncodeNote[] {
  const notes: MidiEncodeNote[] = [];
  WALTZ_MELODY.forEach((row, bar) => {
    let quarter = bar * 3;
    for (const [semitones, length] of row) {
      notes.push({
        tick: quarter * WALTZ_PPQ,
        durationTicks: length * WALTZ_PPQ - 4,
        note: C5 + semitones,
        velocity: quarter === bar * 3 ? 100 : 84,
      });
      quarter += length;
    }
  });
  return notes;
}

/** The waltz accompaniment: root on beat 1, chord tones on beats 2 and 3. */
function waltzAccompaniment(): MidiEncodeNote[] {
  const notes: MidiEncodeNote[] = [];
  WALTZ_CHORDS.forEach(({ root, tones }, bar) => {
    const start = bar * 3 * WALTZ_PPQ;
    notes.push({ tick: start, durationTicks: WALTZ_PPQ - 4, note: root, velocity: 92 });
    for (const beat of [1, 2]) {
      for (const tone of tones) {
        notes.push({
          tick: start + beat * WALTZ_PPQ,
          durationTicks: WALTZ_PPQ / 2,
          note: tone,
          velocity: 64,
        });
      }
    }
  });
  return notes;
}

/** `music-box-waltz.mid`: format 0, 3/4, with a tempo change at bar 9. */
export function musicBoxWaltzMidi(): Uint8Array {
  return encodeMidi({
    format: 0,
    ppq: WALTZ_PPQ,
    tempos: [
      { tick: 0, bpm: WALTZ_BPM },
      { tick: WALTZ_SLOW_BAR * 3 * WALTZ_PPQ, bpm: WALTZ_SLOW_BPM },
    ],
    timeSignatures: [{ numerator: 3, denominator: 4 }],
    lengthTicks: WALTZ_BARS * 3 * WALTZ_PPQ,
    tracks: [
      { name: "Music box", channel: 0, program: WALTZ_PROGRAMS.melody, notes: waltzMelody() },
      {
        name: "Marimba",
        channel: 1,
        program: WALTZ_PROGRAMS.accompaniment,
        notes: waltzAccompaniment(),
      },
    ],
  });
}
