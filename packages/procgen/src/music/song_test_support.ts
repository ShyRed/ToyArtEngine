/**
 * Test support of the sequencer tests (excluded from the Client package): the songs of the rule
 * seeds, straight beats back from swung ones, a layer's notes in a bar range, the Motif's bars.
 *
 * @module
 */

import { generateSong } from "./generate_song.ts";
import type { MusicNote, MusicSong, MusicStyle } from "./music_types.ts";
import { SHIPPED_MUSIC_STYLES } from "./shipped_styles.ts";

/** Seeds per shipped style the rule tests cover (§14.1). */
export const RULE_SEEDS = 200;
/** Seeds per test style (the shapes the shipped styles do not use). */
export const TEST_STYLE_SEEDS = 50;

/**
 * Test styles of the shapes `validateMusicStyle` accepts but no shipped style uses: a waltz in
 * 3/4 and a style of 16-bar sections.
 */
export const RULE_TEST_STYLES: readonly MusicStyle[] = [
  {
    ...SHIPPED_MUSIC_STYLES["cozy-village"],
    name: "test-waltz",
    doc: "Test style: cozy-village in 3/4.",
    beatsPerBar: 3,
  },
  {
    ...SHIPPED_MUSIC_STYLES["bouncy-meadow"],
    name: "test-long-sections",
    doc: "Test style: bouncy-meadow with 16-bar sections.",
    sectionBars: 16,
  },
];

/** The styles the §7.3 rule tests run over: the shipped ones and {@link RULE_TEST_STYLES}. */
export const RULE_STYLES: readonly MusicStyle[] = [
  ...Object.values(SHIPPED_MUSIC_STYLES),
  ...RULE_TEST_STYLES,
];

const songCache = new Map<string, MusicSong[]>();

/** Songs of seeds 1..200 of a shipped style (1..50 of a test style), generated once per run. */
export function songsOf(style: MusicStyle): MusicSong[] {
  let songs = songCache.get(style.name);
  if (songs === undefined) {
    const shipped = Object.hasOwn(SHIPPED_MUSIC_STYLES, style.name);
    const count = shipped ? RULE_SEEDS : TEST_STYLE_SEEDS;
    songs = Array.from({ length: count }, (_, i) => generateSong(style, i + 1));
    songCache.set(style.name, songs);
  }
  return songs;
}

/** A note with its straight (unswung) start and end, beats from the section start. */
export interface StraightNote extends MusicNote {
  readonly start: number;
  readonly end: number;
}

/** The straight beat of a swung one (the inverse of `swingBeat`), on the 8th grid. */
export function unswing(beat: number, swing: number): number {
  const whole = Math.floor(beat + 1e-9);
  const fraction = Math.max(0, beat - whole);
  const straight = fraction <= swing
    ? fraction / (2 * swing)
    : 0.5 + (fraction - swing) / (2 * (1 - swing));
  return whole + Math.round(straight * 1e6) / 1e6;
}

/** The notes of `layer` in section `section` with straight starts and ends. */
export function straightNotes(
  song: MusicSong,
  swing: number,
  section: string,
  layer: string,
): StraightNote[] {
  const spec = song.sections.find((s) => s.name === section);
  return (spec?.notes?.[layer] ?? []).map((note) => ({
    ...note,
    start: unswing(note.beat, swing),
    end: unswing(note.beat + note.length, swing),
  }));
}

/** Bars the song's Motif spans. */
export function motifBars(song: MusicSong): number {
  return Math.floor(Math.max(...song.motif.map((n) => n.beat)) / song.beatsPerBar) + 1;
}

/** Notes starting in bars `from..to-1`, with starts relative to bar `from`. */
export function inBars(
  notes: readonly StraightNote[],
  beatsPerBar: number,
  from: number,
  to: number,
): StraightNote[] {
  return notes
    .filter((n) => n.start >= from * beatsPerBar - 1e-9 && n.start < to * beatsPerBar - 1e-9)
    .map((n) => ({ ...n, start: n.start - from * beatsPerBar, end: n.end - from * beatsPerBar }));
}

/** A comparable fingerprint of notes ignoring humanizing (straight start, length, pitch, instrument). */
export function shape(notes: readonly StraightNote[], withPitch = true): string {
  return notes
    .map((n) => `${n.start}:${n.end - n.start}:${withPitch ? n.note : ""}:${n.instrument}`)
    .join(" ");
}
