/**
 * `midiToScore` (M15 contract §8.3, §14.1): whole bars, the tempo map in beats, velocity 0..1,
 * channel 10 → `feltDrums`, the `instruments`, `layers`, `name` and `loop` options, and long files
 * split into chained sections. The General MIDI table itself is tested by procgen (`gm_map_test.ts`).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { validateMusicScore } from "@toyart/procgen/music";
import { MUSIC_MAX_NOTES_PER_SECTION } from "../audio_constants.ts";
import { parseMidi } from "./midi_parse.ts";
import { MIDI_DRUM_INSTRUMENT, midiToScore } from "./midi_score.ts";
import type { MidiNote, MidiSong } from "./midi_types.ts";
import { midiEvent as ev, midiFile, trackBody } from "./testing/midi_fixture.ts";

/** A two-channel waltz: music box melody on channel 0, drums on channel 10, a tempo change. */
function waltz(): MidiSong {
  const conductor = trackBody([
    { delta: 0, event: ev.tempo(90) },
    { delta: 0, event: ev.timeSignature(3, 2) },
    { delta: 288, event: ev.tempo(120) },
  ]);
  const melody = trackBody([
    { delta: 0, event: ev.program(0, 10) },
    { delta: 0, event: ev.noteOn(0, 84, 127) },
    { delta: 96, event: ev.noteOff(0, 84) },
    { delta: 0, event: ev.noteOn(0, 86, 64) },
    { delta: 192, event: ev.noteOff(0, 86) },
    { delta: 0, event: ev.noteOn(0, 88, 100) },
    { delta: 0, event: ev.noteOff(0, 88) }, // zero-length note
  ]);
  const drums = trackBody([
    { delta: 0, event: ev.noteOn(9, 36, 100) },
    { delta: 24, event: ev.noteOff(9, 36) },
    { delta: 264, event: ev.noteOn(9, 42, 80) },
    { delta: 24, event: ev.noteOff(9, 42) },
  ]);
  return parseMidi(midiFile({ ppq: 96, tracks: [conductor, melody, drums] }));
}

Deno.test("one looping section 'main' of whole bars with the tempo map in beats", () => {
  const score = midiToScore(waltz(), { instruments: { 0: "musicBox" } });
  assertEquals(score.name, "midi");
  assertEquals(score.beatsPerBar, 3);
  assertAlmostEquals(score.bpm, 90, 1e-3);
  assertEquals(score.tempoChanges?.length, 1);
  assertEquals(score.tempoChanges![0].beat, 3);
  assertAlmostEquals(score.tempoChanges![0].bpm, 120, 1e-3);
  assertEquals(score.start, "main");
  assertEquals(score.layers, [{ name: "base", threshold: 0 }]);
  assertEquals(score.sections.length, 1);
  const [main] = score.sections;
  assertEquals(main.name, "main");
  assertEquals(main.bars, 2, "a note at beat 3 needs a second 3/4 bar");
  assertEquals(main.next, undefined, "the section loops by default");
  assertEquals(Object.keys(main.notes!), ["base"]);
});

Deno.test("notes: beats from ticks, velocity 0..1, drums by key, a minimum length of one tick", () => {
  const score = midiToScore(waltz(), { instruments: { 0: "musicBox" } });
  const notes = score.sections[0].notes!.base;
  assertEquals(notes.map((n) => [n.beat, n.note, n.instrument]), [
    [0, 84, "musicBox"],
    [0, 36, MIDI_DRUM_INSTRUMENT],
    [1, 86, "musicBox"],
    [3, 88, "musicBox"],
    [3, 42, MIDI_DRUM_INSTRUMENT],
  ]);
  assertEquals(notes[0].velocity, 1);
  assertAlmostEquals(notes[2].velocity, 64 / 127, 1e-12);
  assertEquals(notes[2].length, 2);
  assertEquals(notes[3].length, 1 / 96, "a zero-length note lasts one tick");
  for (let i = 1; i < notes.length; i++) assert(notes[i].beat >= notes[i - 1].beat, "sorted");
});

Deno.test("the instruments option overrides channel 10; layers split channels", () => {
  const score = midiToScore(waltz(), {
    name: "midi:midi.waltz",
    instruments: { 0: "xylophone", 9: "marimba" },
    layers: { 9: "rhythm" },
    loop: false,
  });
  assertEquals(score.name, "midi:midi.waltz");
  assertEquals(score.layers, [{ name: "base", threshold: 0 }, { name: "rhythm", threshold: 0 }]);
  const main = score.sections[0];
  assertEquals(main.next, null, "loop: false ends the score after the section");
  assertEquals(main.notes!.base.map((n) => n.instrument), ["xylophone", "xylophone", "xylophone"]);
  assertEquals(main.notes!.rhythm.map((n) => [n.note, n.instrument]), [
    [36, "marimba"],
    [42, "marimba"],
  ]);
});

Deno.test("an empty file gives one silent bar on layer base", () => {
  const song = parseMidi(midiFile({ tracks: [trackBody([])] }));
  const score = midiToScore(song);
  assertEquals(score.layers, [{ name: "base", threshold: 0 }]);
  assertEquals(score.sections, [{ name: "main", bars: 1, notes: {} }]);
  assertEquals(score.tempoChanges, undefined);
  assertEquals(score.bpm, 120);
});

/** A synthetic song of `count` quarter notes, one per beat, channel 0. */
function longSong(count: number, beatsPerBar = 4): MidiSong {
  const notes: MidiNote[] = [];
  for (let i = 0; i < count; i++) {
    notes.push({ tick: i * 4, durationTicks: 4, channel: 0, note: 60, velocity: 100, program: 0 });
  }
  return {
    format: 0,
    ppq: 4,
    tempos: [{ tick: 0, bpm: 400 }],
    beatsPerBar,
    notes,
    lengthTicks: count * 4,
  };
}

Deno.test("a long file continues in chained sections within the section limits", () => {
  const score = midiToScore(longSong(300 * 4), { instruments: { 0: "pluck" } });
  assertEquals(score.bpm, 300, "the tempo is clamped into a Music Score's range");
  assertEquals(score.sections.map((s) => [s.name, s.bars, s.next]), [
    ["main", 256, "main2"],
    ["main2", 44, "main"],
  ]);
  const second = score.sections[1].notes!.base;
  assertEquals(second[0].beat, 0, "beats restart at each section");
  assertEquals(second.length, 44 * 4);
});

Deno.test("dense files split before a section passes the note cap", () => {
  const notes: MidiNote[] = [];
  const perBar = 1000;
  for (let bar = 0; bar < 20; bar++) {
    for (let i = 0; i < perBar; i++) {
      notes.push({
        tick: bar * 16 + (i % 16),
        durationTicks: 1,
        channel: 0,
        note: 40 + (i % 40),
        velocity: 90,
        program: 0,
      });
    }
  }
  notes.sort((a, b) => a.tick - b.tick || a.note - b.note);
  const song: MidiSong = {
    format: 0,
    ppq: 4,
    tempos: [{ tick: 0, bpm: 120 }],
    beatsPerBar: 4,
    notes,
    lengthTicks: 20 * 16,
  };
  const score = midiToScore(song, { instruments: { 0: "pluck" } });
  let total = 0;
  for (const section of score.sections) {
    const count = section.notes!.base.length;
    assert(count <= MUSIC_MAX_NOTES_PER_SECTION, `${section.name}: ${count} notes`);
    total += count;
  }
  assertEquals(total, notes.length, "no note is lost");
  assertEquals(score.sections.reduce((sum, s) => sum + s.bars, 0), 20);
});

/** The TAE9811 error `fn` throws. */
function invalidMidi(fn: () => unknown): string {
  const error = assertThrows(fn);
  assert(isToyArtError(error) && error.code === "TAE9811", String(error));
  return error.message;
}

Deno.test("one bar over the note cap fails with TAE9811 instead of losing notes", () => {
  const notes: MidiNote[] = Array.from({ length: MUSIC_MAX_NOTES_PER_SECTION + 1808 }, (_, i) => ({
    tick: i % 16,
    durationTicks: 1,
    channel: 0,
    note: 40 + (i % 40),
    velocity: 90,
    program: 0,
  }));
  notes.sort((a, b) => a.tick - b.tick);
  const song: MidiSong = {
    format: 0,
    ppq: 4,
    tempos: [{ tick: 0, bpm: 120 }],
    beatsPerBar: 4,
    notes,
    lengthTicks: 16,
  };
  assert(invalidMidi(() => midiToScore(song)).includes("bar 1 holds 10000 notes"));
});

Deno.test("a small file with huge delta times fails with TAE9811 at once", () => {
  // ppq 1 in 1/4: one tick per bar; each empty text event moves 0x0FFFFFFF ticks on.
  const events = [
    { delta: 0, event: ev.timeSignature(1, 2) },
    ...Array.from({ length: 50 }, () => ({ delta: 0x0fffffff, event: ev.text("") })),
  ];
  const bytes = midiFile({ ppq: 1, tracks: [trackBody(events)] });
  assert(bytes.length < 1024);
  assert(invalidMidi(() => parseMidi(bytes)).includes("bars, more than 8192"));
  const long: MidiSong = { ...longSong(1), lengthTicks: 4 * 4 * 9000 };
  invalidMidi(() => midiToScore(long));
});

Deno.test("midiToScore output passes validateMusicScore", () => {
  for (const song of [waltz(), longSong(300 * 4), longSong(32 * 256 * 3, 3)]) {
    const score = midiToScore(song, { name: "midi:test" });
    assertEquals(validateMusicScore(score), score);
  }
});
