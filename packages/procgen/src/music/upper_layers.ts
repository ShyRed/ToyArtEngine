/**
 * The `sparkle`, `tension` and `world` layers (M15 contract §7.3): a sparse countermelody of chord
 * tones above the lead's highest note of each bar, an 8th-note ostinato on the chord, and the lead
 * repeated on the world instrument. A sparkle pattern variation moves the mutated phrase's
 * sparkle notes half a beat later.
 *
 * @module
 */

import { DEFAULT_LAYER_DENSITY, OSTINATO_LOW, PATTERN_BARS, VELOCITY } from "./music_constants.ts";
import { songPartRandom } from "./music_seeds.ts";
import type { LeadPart, RawNote, SectionPlan, SongPlan } from "./song_parts.ts";
import { chordFifth, chordNotes, foldIntoRange } from "./theory.ts";
import { TOY_INSTRUMENTS } from "./toy_instruments.ts";
import { phraseMutation } from "./variation.ts";

/** Ranges for instruments the shipped bank does not know, by role (TUNED). */
const ROLE_RANGES = {
  sparkle: [72, 96],
  tension: [55, 84],
  world: [48, 96],
} as const satisfies Record<string, readonly [number, number]>;

/** The playable range of `instrument`, or the role's range for an instrument the bank lacks. */
export function instrumentRange(
  instrument: string,
  role: keyof typeof ROLE_RANGES,
): readonly [number, number] {
  const known = TOY_INSTRUMENTS[instrument];
  return known?.kind === "pitched" ? known.range : ROLE_RANGES[role];
}

/** The sparse countermelody of `section`, every note above the lead's highest note of its bar. */
export function generateSparkle(
  plan: SongPlan,
  section: SectionPlan,
  lead: LeadPart,
  instrument: string,
): RawNote[] {
  const random = songPartRandom(plan.seed, "sparkle", section.name);
  const density = plan.style.layers.sparkle?.density ?? DEFAULT_LAYER_DENSITY;
  const { beatsPerBar } = plan;
  const onsets = Array.from({ length: PATTERN_BARS * beatsPerBar }, () => random.chance(density));
  for (let bar = 0; bar < PATTERN_BARS; bar++) {
    // Every bar of the pattern sounds at least once: its last beat.
    const slots = onsets.slice(bar * beatsPerBar, (bar + 1) * beatsPerBar);
    if (!slots.includes(true)) onsets[(bar + 1) * beatsPerBar - 1] = true;
  }
  const steps = onsets.map(() => random.int(0, 2));
  const [low, high] = instrumentRange(instrument, "sparkle");
  const notes: RawNote[] = [];
  for (let bar = 0; bar < plan.sectionBars; bar++) {
    const later = phraseMutation(plan.seed, section.name, Math.floor(bar / PATTERN_BARS)) ===
        "sparklePattern"
      ? 0.5
      : 0;
    const above = Math.max(lead.barHighs[bar] ?? plan.window.high, low - 1);
    const tones = chordNotes(section.chords[bar], above + 1, high);
    if (tones.length === 0) continue;
    for (let beat = 0; beat < beatsPerBar; beat++) {
      const slot = (bar % PATTERN_BARS) * beatsPerBar + beat;
      if (!onsets[slot]) continue;
      notes.push({
        beat: bar * beatsPerBar + beat + later,
        length: 1,
        note: tones[steps[slot] % tones.length],
        velocity: VELOCITY.sparkle,
        instrument,
      });
    }
  }
  return notes;
}

/** The tension ostinato of `section`: root, fifth, octave, fifth on 8ths, thinned by density. */
export function generateTension(
  plan: SongPlan,
  section: SectionPlan,
  instrument: string,
): RawNote[] {
  const random = songPartRandom(plan.seed, "tension", section.name);
  const density = plan.style.layers.tension?.density ?? DEFAULT_LAYER_DENSITY;
  const { beatsPerBar } = plan;
  const eighths = PATTERN_BARS * beatsPerBar * 2;
  // Downbeats always sound; other 8ths with the layer's density.
  const on = Array.from({ length: eighths }, (_, i) => random.chance(density) || i % 2 === 0);
  const [low, high] = instrumentRange(instrument, "tension");
  const notes: RawNote[] = [];
  for (let bar = 0; bar < plan.sectionBars; bar++) {
    const chord = section.chords[bar];
    const root = OSTINATO_LOW + ((chord.root - OSTINATO_LOW) % 12 + 12) % 12;
    // Root, the chord's own fifth, octave, fifth: diminished and augmented chords stay in the chord.
    const fifth = chordFifth(chord);
    const figure = [0, fifth, 12, fifth];
    for (let i = 0; i < beatsPerBar * 2; i++) {
      if (!on[(bar % PATTERN_BARS) * beatsPerBar * 2 + i]) continue;
      notes.push({
        beat: bar * beatsPerBar + i * 0.5,
        length: 0.5,
        note: foldIntoRange(root + figure[i % figure.length], low, high),
        velocity: VELOCITY.ostinato,
        instrument,
      });
    }
  }
  return notes;
}

/** The lead of `section` repeated on the world instrument (same notes, folded into its range). */
export function generateWorld(lead: LeadPart, instrument: string): RawNote[] {
  const [low, high] = instrumentRange(instrument, "world");
  return lead.notes.map((note) => ({
    ...note,
    note: foldIntoRange(note.note, low, high),
    instrument,
  }));
}
