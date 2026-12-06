/**
 * The `base` layer (M15 contract §7.3): pad chords voiced close with smooth voice leading, and a
 * bouncy bass on roots and fifths in C2–C3. Its 4-bar pattern repeats; a chord voicing variation
 * moves the mutated phrase's pad voicings up one inversion.
 *
 * @module
 */

import {
  BASS_HIGH,
  BASS_LOW,
  DEFAULT_LAYER_DENSITY,
  PAD_VOICING_HIGH,
  PAD_VOICING_LOW,
  PATTERN_BARS,
  VELOCITY,
} from "./music_constants.ts";
import { songPartRandom } from "./music_seeds.ts";
import type { RawNote, SectionPlan, SongPlan } from "./song_parts.ts";
import { type Chord, chordFifth } from "./theory.ts";
import { phraseMutation } from "./variation.ts";

/** The pad and bass of `section` (instruments by role: `[pad, bass]`; either may be missing). */
export function generateBase(
  plan: SongPlan,
  section: SectionPlan,
  instruments: readonly string[],
): RawNote[] {
  const [pad, bass] = instruments;
  const random = songPartRandom(plan.seed, "base", section.name);
  const density = plan.style.layers.base?.density ?? DEFAULT_LAYER_DENSITY;
  // One pickup flag per bar of the 4-bar pattern, drawn whether or not a bass plays.
  const pickups = Array.from({ length: PATTERN_BARS }, () => random.chance(density / 2));
  const { beatsPerBar } = plan;
  const notes: RawNote[] = [];
  let voicing: number[] | undefined;
  for (let bar = 0; bar < plan.sectionBars; bar++) {
    const chord = section.chords[bar];
    const start = bar * beatsPerBar;
    const phrase = Math.floor(bar / PATTERN_BARS);
    if (pad !== undefined) {
      // Each phrase starts from the same voicing, so its pattern repeats exactly.
      voicing = voiceLead(chord, bar % PATTERN_BARS === 0 ? undefined : voicing);
      const raised = phraseMutation(plan.seed, section.name, phrase) === "chordVoicing";
      const tones = raised ? raiseInversion(voicing) : voicing;
      const half = beatsPerBar % 2 === 0 ? beatsPerBar / 2 : beatsPerBar;
      for (let beat = 0; beat < beatsPerBar; beat += half) {
        for (const note of tones) {
          notes.push({
            beat: start + beat,
            length: half,
            note,
            velocity: VELOCITY.pad,
            instrument: pad,
          });
        }
      }
    }
    if (bass !== undefined) {
      const root = bassRoot(chord);
      // The chord's own fifth: diminished and augmented chords keep their bass in the chord.
      const interval = chordFifth(chord);
      const fifth = root + interval <= BASS_HIGH ? root + interval : root + interval - 12;
      notes.push({ beat: start, length: 1, note: root, velocity: VELOCITY.bass, instrument: bass });
      if (beatsPerBar >= 3) {
        notes.push({
          beat: start + 2,
          length: 1,
          note: fifth,
          velocity: VELOCITY.bass * 0.9,
          instrument: bass,
        });
      }
      if (pickups[bar % PATTERN_BARS]) {
        const octave = root + 12 <= BASS_HIGH ? root + 12 : root;
        notes.push({
          beat: start + beatsPerBar - 0.5,
          length: 0.5,
          note: octave,
          velocity: VELOCITY.bass * 0.8,
          instrument: bass,
        });
      }
    }
  }
  return notes;
}

/** The chord root in C2..B2 (36–47), so its fifth or fourth below stays in C2–C3. */
function bassRoot(chord: Chord): number {
  return BASS_LOW + ((chord.root - (BASS_LOW % 12)) % 12 + 12) % 12;
}

/**
 * The chord's tones (up to four) in close position between PAD_VOICING_LOW and
 * PAD_VOICING_HIGH, choosing the inversion nearest the previous voicing.
 */
function voiceLead(chord: Chord, previous: readonly number[] | undefined): number[] {
  const classes = chord.pitchClasses.slice(0, 4);
  const options: number[][] = [];
  for (let inversion = 0; inversion < classes.length; inversion++) {
    const voicing: number[] = [];
    let floor = PAD_VOICING_LOW;
    for (let i = 0; i < classes.length; i++) {
      const pc = classes[(inversion + i) % classes.length];
      const note = floor + ((pc - floor) % 12 + 12) % 12;
      voicing.push(note);
      floor = note + 1;
    }
    if (voicing[voicing.length - 1] <= PAD_VOICING_HIGH) options.push(voicing);
  }
  if (options.length === 0) {
    return [PAD_VOICING_LOW + ((classes[0] - PAD_VOICING_LOW) % 12 + 12) % 12];
  }
  if (previous === undefined) return options[0];
  const centre = previous.reduce((a, b) => a + b, 0) / previous.length;
  let best = options[0];
  for (const option of options) {
    const distance = Math.abs(option.reduce((a, b) => a + b, 0) / option.length - centre);
    const bestDistance = Math.abs(best.reduce((a, b) => a + b, 0) / best.length - centre);
    if (distance < bestDistance) best = option;
  }
  return best;
}

/** The next inversion up: the lowest tone moves up an octave. */
function raiseInversion(voicing: readonly number[]): number[] {
  if (voicing.length < 2) return voicing.map((note) => note + 12);
  return [...voicing.slice(1), voicing[0] + 12];
}
