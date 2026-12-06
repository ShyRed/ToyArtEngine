/**
 * The §7.3 generation rules over 200 seeds per shipped style: rhythm, ranges, variation,
 * humanizing and layers. Choices, structure, harmony, Motif and melody are in
 * `music_rules_test.ts`.
 */

import { assert, assertEquals } from "@std/assert";
import { generateSong } from "./generate_song.ts";
import { BASS_HIGH, BASS_LOW, STANDARD_LAYERS } from "./music_constants.ts";
import type { MusicStyle } from "./music_types.ts";

import {
  inBars,
  motifBars,
  RULE_STYLES,
  shape,
  songsOf,
  straightNotes,
  unswing,
} from "./song_test_support.ts";
import { SHIPPED_MUSIC_STYLES } from "./shipped_styles.ts";
import { validateMusicStyle } from "./style_check.ts";
import { chordOf, isChordTone } from "./theory.ts";
import { TOY_INSTRUMENTS } from "./toy_instruments.ts";
import { variationAspect } from "./variation.ts";

const EPSILON = 1e-6;

for (const style of RULE_STYLES) {
  const bpb = style.beatsPerBar;

  Deno.test(`${style.name}: lead on 8ths and quarters, syncopation on the and of 2 or 4`, () => {
    let bars = 0;
    let syncopated = 0;
    for (const song of songsOf(style)) {
      for (const section of song.sections) {
        const lead = straightNotes(song, style.swing, section.name, "melody");
        for (const note of lead) {
          const length = Math.round((note.end - note.start) * 1e4) / 1e4;
          assert(length === 0.5 || length === 1, `${song.name}: length ${length}`);
          assert(Math.abs(note.start * 2 - Math.round(note.start * 2)) < EPSILON, "8th grid");
        }
        for (let bar = 0; bar < section.bars; bar++) {
          const barNotes = inBars(lead, bpb, bar, bar + 1);
          const starts = barNotes.map((n) => n.start);
          if (starts.length === 0) continue;
          if (bar % 4 >= motifBars(song)) bars++;
          let found = false;
          for (let beat = 0; beat < bpb; beat++) {
            // A held note covering the beat (the figure's own tail) is no syncopation.
            const covered = barNotes.some((n) =>
              n.start < beat - EPSILON && n.end > beat + EPSILON
            );
            const andOnly = starts.includes(beat + 0.5) && !starts.includes(beat) && !covered;
            if (!andOnly) continue;
            assert(
              beat === 1 || beat === 3,
              `${song.name} bar ${bar}: syncopation on beat ${beat}`,
            );
            found = true;
          }
          // The chance applies to drawn bars; the Motif's bars repeat (and shift) one draw.
          const walkBar = bar % 4 >= motifBars(song);
          if (walkBar && found) syncopated++;
        }
      }
    }
    const share = syncopated / bars;
    assert(
      Math.abs(share - style.melody.syncopation) <= 0.1,
      `syncopated bar share ${share.toFixed(3)} vs ${style.melody.syncopation}`,
    );
  });

  Deno.test(`${style.name}: at most one lead rest bar per 4`, () => {
    for (const song of songsOf(style)) {
      for (const section of song.sections) {
        const lead = straightNotes(song, style.swing, section.name, "melody");
        for (let group = 0; group < section.bars; group += 4) {
          let rests = 0;
          for (let bar = group; bar < group + 4; bar++) {
            if (inBars(lead, bpb, bar, bar + 1).length === 0) rests++;
          }
          assert(
            rests <= 1,
            `${song.name} ${section.name} bars ${group}-${group + 3}: ${rests} rests`,
          );
        }
      }
    }
  });

  Deno.test(`${style.name}: bass in C2-C3, sparkle above the lead, notes in their ranges`, () => {
    const bass = style.layers.base!.instruments[1];
    for (const song of songsOf(style)) {
      for (const section of song.sections) {
        for (const note of section.notes!.base) {
          if (note.instrument === bass) assert(note.note >= BASS_LOW && note.note <= BASS_HIGH);
        }
        const lead = straightNotes(song, style.swing, section.name, "melody");
        const sparkle = straightNotes(song, style.swing, section.name, "sparkle");
        for (const note of sparkle) {
          const bar = Math.floor(note.start / bpb);
          const barLead = inBars(lead, bpb, bar, bar + 1).map((n) => n.note);
          const ceiling = barLead.length > 0 ? Math.max(...barLead) : -Infinity;
          assert(
            note.note > ceiling,
            `${song.name} ${section.name} bar ${bar}: sparkle ${note.note}`,
          );
        }
        for (const notes of Object.values(section.notes!)) {
          for (const note of notes) {
            const instrument = TOY_INSTRUMENTS[note.instrument];
            if (instrument?.kind !== "pitched") continue;
            assert(note.note >= instrument.range[0] && note.note <= instrument.range[1]);
          }
        }
      }
    }
  });

  Deno.test(`${style.name}: each 8-bar block mutates exactly the drawn aspect`, () => {
    const drums = style.layers.rhythm!.instruments[0];
    for (const song of songsOf(style)) {
      const walkFrom = motifBars(song);
      for (const section of song.sections) {
        for (let block = 0; block * 8 < section.bars; block++) {
          const aspect = variationAspect(song.seed, section.name, block);
          const halves = (
            layer: string,
            filter: (i: string) => boolean,
            from = 0,
            pitch = true,
          ) => {
            const notes = straightNotes(song, style.swing, section.name, layer)
              .filter((n) => filter(n.instrument));
            const first = block * 8;
            return [
              shape(inBars(notes, bpb, first + from, first + 4), pitch),
              shape(inBars(notes, bpb, first + 4 + from, first + 8), pitch),
            ];
          };
          const [drumsA, drumsB] = halves("rhythm", (i) => i === drums);
          assertEquals(drumsA === drumsB, aspect !== "percussionFill", `${song.name} drums`);
          const [padA, padB] = halves("base", (i) => i === style.layers.base!.instruments[0]);
          assertEquals(padA === padB, aspect !== "chordVoicing", `${song.name} pad`);
          const [sparkleA, sparkleB] = halves("sparkle", () => true, 0, false);
          assertEquals(sparkleA === sparkleB, aspect !== "sparklePattern", `${song.name} sparkle`);
          const [leadA, leadB] = halves("melody", () => true, walkFrom, false);
          if (aspect === "leadRhythm") assert(leadA !== leadB, `${song.name} lead rhythm`);
          else assertEquals(leadA, leadB, `${song.name} lead rhythm`);
        }
      }
    }
  });

  Deno.test(`${style.name}: swing on off-beat 8ths, nudges and velocities within humanize`, () => {
    const straight: MusicStyle = { ...style, humanize: { timingMs: 0, velocity: 0 } };
    for (const song of songsOf(style).slice(0, 50)) {
      const plain = generateSong(straight, song.seed);
      for (const [s, section] of song.sections.entries()) {
        for (const layer of Object.keys(section.notes!)) {
          const notes = section.notes![layer];
          const base = plain.sections[s].notes![layer];
          assertEquals(notes.length, base.length);
          notes.forEach((note, i) => {
            const fraction = note.beat - Math.floor(note.beat + EPSILON);
            assert(
              Math.abs(fraction) < EPSILON || Math.abs(fraction - style.swing) < EPSILON,
              `${song.name}: beat ${note.beat} is not on the swung 8th grid`,
            );
            assertEquals([note.beat, note.note, note.instrument], [
              base[i].beat,
              base[i].note,
              base[i].instrument,
            ]);
            assert(Math.abs(note.nudgeMs ?? 0) <= style.humanize.timingMs + EPSILON);
            const ratio = note.velocity / base[i].velocity;
            assert(Math.abs(ratio - 1) <= style.humanize.velocity + 0.01, `velocity ${ratio}`);
          });
        }
      }
    }
  });

  Deno.test(`${style.name}: all six layers; world repeats the melody`, () => {
    const world = style.layers.world!.instruments[0];
    for (const song of songsOf(style)) {
      assertEquals(song.layers.map((l) => l.name), [...STANDARD_LAYERS]);
      assertEquals(song.layers.map((l) => l.threshold), [0, 0.2, 0.4, 0.6, 0.8, null]);
      for (const section of song.sections) {
        const melody = section.notes!.melody;
        const echo = section.notes!.world;
        assertEquals(echo.length, melody.length);
        echo.forEach((note, i) => {
          assertEquals(note.instrument, world);
          assertEquals([note.beat, note.length], [melody[i].beat, melody[i].length]);
          assertEquals((note.note - melody[i].note) % 12, 0);
        });
        for (const layer of STANDARD_LAYERS) {
          assert(section.notes![layer].length > 0, `${song.name} ${section.name}: ${layer} empty`);
        }
      }
    }
  });
}

Deno.test("bass and tension play the chord's own fifth over diminished and augmented chords", () => {
  const style = validateMusicStyle({
    ...SHIPPED_MUSIC_STYLES["cozy-village"],
    name: "test-dim-aug",
    scales: ["major"],
    progressions: [["I", "vii°", "III+", "IV"]],
  });
  const bass = style.layers.base!.instruments[1];
  const bpb = style.beatsPerBar;
  for (let seed = 1; seed <= 50; seed++) {
    const song = generateSong(style, seed);
    for (const section of song.sections) {
      const tones = [
        ...section.notes!.base.filter((note) => note.instrument === bass),
        ...section.notes!.tension,
      ];
      for (const note of tones) {
        const bar = Math.floor(unswing(note.beat, style.swing) / bpb);
        const chord = chordOf(style.progressions[0][bar % 4], song.key, song.scale);
        assert(
          isChordTone(chord, note.note),
          `${song.name} ${section.name} bar ${bar}: ${note.note} is not in ${chord.symbol}`,
        );
      }
    }
  }
});
