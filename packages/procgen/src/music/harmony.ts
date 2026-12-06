/**
 * Song structure and harmony (M15 contract §7.3 Structure, Harmony, Ranges): the distinct
 * sections of a form and their successors, one chord per bar repeated every 4 bars, and where the
 * lead sits (the tonic its degrees count from and the window it stays in).
 *
 * @module
 */

import { PATTERN_BARS } from "./music_constants.ts";
import { degreeSemitones } from "./motif.ts";
import type { MotifNote, MusicStyle, NoteName, ScaleName } from "./music_types.ts";
import type { SectionPlan } from "./song_parts.ts";
import { chordOf, PITCH_CLASSES } from "./theory.ts";

/** The distinct section names of `form`, in order of first appearance. */
export function distinctSections(form: readonly string[]): string[] {
  return [...new Set(form)];
}

/**
 * The section after each distinct name: the entry after its first appearance in `form`, the
 * last entry wrapping to the first (A, A2, B, A plays A → A2 → B → A → A2 ...).
 */
export function sectionSuccessors(form: readonly string[]): Map<string, string> {
  const next = new Map<string, string>();
  form.forEach((name, i) => {
    if (!next.has(name)) next.set(name, form[(i + 1) % form.length]);
  });
  return next;
}

/**
 * The section whose progression `name` plays: a varied section (`A2`, the name of an earlier
 * section plus digits) plays its original's; every other section its own.
 */
export function progressionOwner(name: string, names: readonly string[]): string {
  const base = name.replace(/\d+$/, "");
  return base !== name && names.includes(base) ? base : name;
}

/** The sections of a song: chords per bar from each section's progression, and successors. */
export function planSections(
  style: MusicStyle,
  key: NoteName,
  scale: ScaleName,
  progressionOf: ReadonlyMap<string, number>,
): SectionPlan[] {
  const names = distinctSections(style.form);
  const successors = sectionSuccessors(style.form);
  return names.map((name) => {
    const romans = style.progressions[progressionOf.get(progressionOwner(name, names)) ?? 0];
    const chords = Array.from(
      { length: style.sectionBars },
      (_, bar) => chordOf(romans[bar % PATTERN_BARS], key, scale),
    );
    return { name, romans, chords, next: successors.get(name) ?? name };
  });
}

/** Where the lead sits: the MIDI tonic of degree 0 and the window its notes stay in. */
export interface LeadPlacement {
  readonly tonic: number;
  readonly window: { readonly low: number; readonly high: number };
}

/**
 * Places the lead: the tonic (of `key`) that puts the Motif nearest the middle of the style's
 * `low..high` while fitting it, then a window of `rangeSemitones` inside `low..high` centred on
 * the Motif and containing it.
 */
export function placeLead(
  style: MusicStyle,
  key: NoteName,
  scale: ScaleName,
  motif: readonly MotifNote[],
): LeadPlacement {
  const { low, high, rangeSemitones } = style.melody;
  const offsets = motif.map((note) => degreeSemitones(scale, note.degree));
  const lowest = Math.min(...offsets);
  const highest = Math.max(...offsets);
  const centre = (low + high) / 2;
  let tonic = low + ((PITCH_CLASSES[key] - low) % 12 + 12) % 12;
  let best = Infinity;
  for (let candidate = tonic - 12; candidate <= high; candidate += 12) {
    const outside = Math.max(0, low - (candidate + lowest)) +
      Math.max(0, candidate + highest - high);
    const off = Math.abs(candidate + (lowest + highest) / 2 - centre) + 100 * outside;
    if (off < best) {
      best = off;
      tonic = candidate;
    }
  }
  const span = Math.min(rangeSemitones, high - low);
  const motifLow = tonic + lowest;
  const motifHigh = tonic + highest;
  const wanted = Math.round((motifLow + motifHigh) / 2 - span / 2);
  const windowLow = clamp(wanted, Math.max(low, motifHigh - span), Math.min(motifLow, high - span));
  const safeLow = clamp(windowLow, low, high - span);
  return { tonic, window: { low: safeLow, high: safeLow + span } };
}

function clamp(value: number, min: number, max: number): number {
  return min > max ? min : Math.min(max, Math.max(min, value));
}
