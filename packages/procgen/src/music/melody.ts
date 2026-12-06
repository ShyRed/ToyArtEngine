/**
 * The lead line (M15 contract §7.3 Melody, Rhythm, Motif): each 4-bar phrase opens with the Motif
 * (as written in the first phrase of the song, varied after that) and continues on a 4-bar rhythm
 * pattern by the melodic walk: strong notes on chord tones, interval shares steered towards the
 * style's, every note inside the lead window.
 *
 * @module
 */

import type { IntervalShares } from "./interval_shares.ts";
import { approaching, nearest, pickNext } from "./melody_walk.ts";
import { motifVariations, placeMotif } from "./motif_placement.ts";
import {
  DEFAULT_LAYER_DENSITY,
  PATTERN_BARS,
  REST_BAR_CHANCE,
  VELOCITY,
} from "./music_constants.ts";
import { songPartRandom } from "./music_seeds.ts";
import { type BarRhythm, drawBarRhythm, isStrongInPhrase, mutateBarRhythm } from "./rhythm.ts";
import type { LeadPart, RawNote, SectionPlan, SongPlan } from "./song_parts.ts";
import { type Chord, chordNotes, scaleNotes } from "./theory.ts";
import { phraseMutation } from "./variation.ts";

/**
 * The lead of `section` on `instrument`. `statesMotif` is true for the song's first section,
 * whose first phrase states the Motif as written. `shares` carries the interval counts across the
 * song's sections.
 */
export function generateLead(
  plan: SongPlan,
  section: SectionPlan,
  statesMotif: boolean,
  instrument: string,
  shares: IntervalShares,
): LeadPart {
  const { beatsPerBar, motifBars, window } = plan;
  const random = songPartRandom(plan.seed, "lead", section.name);
  const pattern = drawWalkPattern(plan, random);
  const scalePool = scaleNotes(plan.key, plan.scale, window.low, window.high);
  const notes: RawNote[] = [];
  let previous: number | undefined;

  for (let phrase = 0; phrase * PATTERN_BARS < plan.sectionBars; phrase++) {
    const firstBar = phrase * PATTERN_BARS;
    const chords = section.chords.slice(firstBar, firstBar + PATTERN_BARS);
    const variation = statesMotif && phrase === 0
      ? undefined
      : random.pick(motifVariations(beatsPerBar, plan.scale));
    const motif = placeMotif(plan, chords, variation, previous);
    const walk = phraseMutation(plan.seed, section.name, phrase) === "leadRhythm"
      ? mutatePattern(pattern)
      : pattern;

    const phraseNotes: { beat: number; length: number; note?: number }[] = [...motif];
    walk.forEach((bar, i) => {
      const barStart = (motifBars + i) * beatsPerBar;
      for (const n of bar) phraseNotes.push({ beat: barStart + n.beat, length: n.length });
    });
    phraseNotes.forEach((entry, i) => {
      const bar = Math.floor(entry.beat / beatsPerBar);
      const strong = isStrongInPhrase(entry.beat, entry.length, beatsPerBar);
      let note: number;
      if (entry.note !== undefined) {
        note = entry.note;
      } else {
        const pool = strong ? chordNotes(chords[bar], window.low, window.high) : scalePool;
        const candidates = approaching(
          pool.filter((n) => n !== previous),
          nextTargets(phraseNotes[i + 1], chords, plan),
        );
        note = previous === undefined
          ? nearest(pool, Math.round((window.low + window.high) / 2))
          : pickNext(previous, candidates, shares.next(random), random);
      }
      if (previous !== undefined) shares.record(note - previous);
      previous = note;
      notes.push({
        beat: firstBar * beatsPerBar + entry.beat,
        length: entry.length,
        note,
        velocity: strong ? VELOCITY.leadAccent : VELOCITY.lead,
        instrument,
      });
    });
  }
  return { notes, barHighs: barHighs(notes, plan) };
}

/** The notes the next note may land on: its fixed pitch, or the chord tones of a strong note. */
function nextTargets(
  next: { beat: number; length: number; note?: number } | undefined,
  chords: readonly Chord[],
  plan: SongPlan,
): readonly number[] {
  if (next === undefined) return [];
  if (next.note !== undefined) return [next.note];
  if (!isStrongInPhrase(next.beat, next.length, plan.beatsPerBar)) return [];
  const bar = Math.floor(next.beat / plan.beatsPerBar);
  return chordNotes(chords[bar], plan.window.low, plan.window.high);
}

/**
 * The rhythm of the bars after the Motif in a 4-bar phrase, drawn once per section: the last bar
 * rests with chance `REST_BAR_CHANCE` (at most one rest bar per 4).
 */
function drawWalkPattern(plan: SongPlan, random: ReturnType<typeof songPartRandom>): BarRhythm[] {
  const density = plan.style.layers.melody?.density ?? DEFAULT_LAYER_DENSITY;
  const bars: BarRhythm[] = [];
  for (let bar = plan.motifBars; bar < PATTERN_BARS; bar++) {
    const rests = random.chance(REST_BAR_CHANCE) && bar === PATTERN_BARS - 1;
    const rhythm = drawBarRhythm(random, plan.beatsPerBar, density, plan.style.melody.syncopation);
    bars.push(rests ? [] : rhythm);
  }
  return bars;
}

/** The walk pattern with its first bar that can change mutated (§7.3 Variation, lead rhythm). */
function mutatePattern(pattern: readonly BarRhythm[]): BarRhythm[] {
  const result = [...pattern];
  for (let i = 0; i < result.length; i++) {
    const mutated = mutateBarRhythm(result[i]);
    if (mutated !== result[i]) {
      result[i] = mutated;
      break;
    }
  }
  return result;
}

function barHighs(notes: readonly RawNote[], plan: SongPlan): (number | undefined)[] {
  const highs: (number | undefined)[] = new Array(plan.sectionBars).fill(undefined);
  for (const note of notes) {
    const bar = Math.floor(note.beat / plan.beatsPerBar);
    highs[bar] = Math.max(highs[bar] ?? -Infinity, note.note);
  }
  return highs;
}
