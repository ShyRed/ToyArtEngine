/**
 * The `rhythm` layer (M15 contract §7.3): a felt drum groove (kick, backbeat, shaker 8ths, a
 * triangle on each section's downbeat) and plucked off-beat chord chops. Its 4-bar pattern
 * repeats; a percussion fill variation turns the second half of the mutated phrase's last bar into
 * a tom run.
 *
 * @module
 */

import { GM_DRUM_KEYS } from "./gm_map.ts";
import {
  CHOP_HIGH,
  CHOP_LOW,
  DEFAULT_LAYER_DENSITY,
  PATTERN_BARS,
  VELOCITY,
} from "./music_constants.ts";
import { songPartRandom } from "./music_seeds.ts";
import type { RawNote, SectionPlan, SongPlan } from "./song_parts.ts";
import { chordNotes } from "./theory.ts";
import { phraseMutation } from "./variation.ts";

/** The tom run of a fill, high to low, on 8ths. */
const FILL = [GM_DRUM_KEYS.tomHigh, GM_DRUM_KEYS.tomHigh, GM_DRUM_KEYS.tomLow, GM_DRUM_KEYS.tomLow];

/** The drums and chops of `section` (instruments by role: `[drums, chops]`). */
export function generateRhythm(
  plan: SongPlan,
  section: SectionPlan,
  instruments: readonly string[],
): RawNote[] {
  const [drums, chops] = instruments;
  const random = songPartRandom(plan.seed, "rhythm", section.name);
  const density = plan.style.layers.rhythm?.density ?? DEFAULT_LAYER_DENSITY;
  const { beatsPerBar } = plan;
  // The pattern's draws, in order: backbeat piece, on-beat shakers, extra kicks, chop beats.
  const backbeat = random.chance(0.5) ? GM_DRUM_KEYS.snare : GM_DRUM_KEYS.clap;
  const slots = PATTERN_BARS * beatsPerBar;
  const shakerOnBeat = Array.from({ length: slots }, () => random.chance(density));
  const extraKick = Array.from({ length: PATTERN_BARS }, () => random.chance(density / 2));
  const chopOn = Array.from({ length: slots }, () => random.chance(0.4 + density / 2));

  const notes: RawNote[] = [];
  const hit = (beat: number, key: number, velocity: number) => {
    if (drums !== undefined) {
      notes.push({ beat, length: 0.5, note: key, velocity, instrument: drums });
    }
  };
  for (let bar = 0; bar < plan.sectionBars; bar++) {
    const start = bar * beatsPerBar;
    const inPattern = bar % PATTERN_BARS;
    const phrase = Math.floor(bar / PATTERN_BARS);
    const fill = inPattern === PATTERN_BARS - 1 &&
      phraseMutation(plan.seed, section.name, phrase) === "percussionFill";
    const fillFrom = beatsPerBar / 2;
    if (inPattern === 0) hit(start, GM_DRUM_KEYS.triangle, VELOCITY.shaker);
    for (let beat = 0; beat < beatsPerBar; beat++) {
      const at = start + beat;
      if (fill && beat >= fillFrom) continue;
      if (beat === 0 || (beatsPerBar === 4 && beat === 2)) {
        hit(at, GM_DRUM_KEYS.kick, VELOCITY.kick);
      } else hit(at, backbeat, VELOCITY.snare);
      if (shakerOnBeat[inPattern * beatsPerBar + beat]) {
        hit(at, GM_DRUM_KEYS.shaker, VELOCITY.shaker);
      }
      hit(at + 0.5, GM_DRUM_KEYS.shaker, VELOCITY.shaker * 0.8);
    }
    if (extraKick[inPattern] && beatsPerBar === 4 && !fill) {
      hit(start + 2.5, GM_DRUM_KEYS.kick, VELOCITY.kick * 0.8);
    }
    if (fill) {
      for (let i = 0; fillFrom + i * 0.5 < beatsPerBar; i++) {
        hit(start + fillFrom + i * 0.5, FILL[i % FILL.length], VELOCITY.fill);
      }
    }
    if (chops !== undefined) {
      const tones = chordNotes(section.chords[bar], CHOP_LOW, CHOP_HIGH).slice(0, 3);
      for (let beat = 0; beat < beatsPerBar; beat++) {
        if (!chopOn[inPattern * beatsPerBar + beat]) continue;
        for (const note of tones) {
          notes.push({
            beat: start + beat + 0.5,
            length: 0.5,
            note,
            velocity: VELOCITY.chop,
            instrument: chops,
          });
        }
      }
    }
  }
  return notes;
}
