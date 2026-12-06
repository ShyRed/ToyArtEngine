/**
 * The Standard MIDI File writer (M15 §8.1, §12.1): variable-length quantities, tempo values, the
 * header and track layout of formats 0 and 1, running status, note on with velocity 0, overlapping
 * notes of one key, end-of-track padding, determinism and range checks. Its output passes the
 * importer's header check and a minimal parse.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { readMidiHeader } from "../import_midi.ts";
import {
  bpmToMicrosecondsPerQuarter,
  encodeMidi,
  encodeVariableLength,
  type MidiFileSpec,
} from "./midi_encode.ts";
import { readMidiFile, readMidiNotes } from "./midi_test_reader.ts";

/** Ticks per quarter note of the test tunes. */
const PPQ = 96;

/** A short original two-channel phrase in 3/4 with a tempo change in bar 2. */
const PHRASE: MidiFileSpec = {
  format: 1,
  ppq: PPQ,
  tempos: [{ tick: 0, bpm: 100 }, { tick: 3 * PPQ, bpm: 90 }],
  timeSignatures: [{ numerator: 3, denominator: 4 }],
  tracks: [
    {
      name: "tine",
      channel: 0,
      program: 10,
      notes: [
        { tick: 0, durationTicks: PPQ, note: 72, velocity: 90 },
        { tick: PPQ, durationTicks: PPQ, note: 76, velocity: 80 },
        { tick: 2 * PPQ, durationTicks: PPQ, note: 79, velocity: 85 },
        { tick: 3 * PPQ, durationTicks: 3 * PPQ, note: 77, velocity: 70 },
      ],
    },
    {
      name: "bass",
      channel: 1,
      program: 32,
      programChanges: [{ tick: 3 * PPQ, program: 33 }],
      notes: [
        { tick: 0, durationTicks: 3 * PPQ, note: 48, velocity: 100 },
        { tick: 3 * PPQ, durationTicks: 3 * PPQ, note: 53, velocity: 100 },
      ],
    },
  ],
  lengthTicks: 6 * PPQ,
};

Deno.test("encodeVariableLength writes 7 bits per byte, high bit set on all but the last", () => {
  assertEquals(encodeVariableLength(0), [0x00]);
  assertEquals(encodeVariableLength(0x7f), [0x7f]);
  assertEquals(encodeVariableLength(0x80), [0x81, 0x00]);
  assertEquals(encodeVariableLength(0x2000), [0xc0, 0x00]);
  assertEquals(encodeVariableLength(0x3fff), [0xff, 0x7f]);
  assertEquals(encodeVariableLength(0x4000), [0x81, 0x80, 0x00]);
  assertEquals(encodeVariableLength(0x0fffffff), [0xff, 0xff, 0xff, 0x7f]);
  assertThrows(() => encodeVariableLength(-1), RangeError);
  assertThrows(() => encodeVariableLength(0x10000000), RangeError);
});

Deno.test("bpmToMicrosecondsPerQuarter: 120 BPM is 500 000 µs", () => {
  assertEquals(bpmToMicrosecondsPerQuarter(120), 500_000);
  assertEquals(bpmToMicrosecondsPerQuarter(90), 666_667);
});

Deno.test("format 1: header, a conductor track and one track per channel pass the import check", () => {
  const bytes = encodeMidi(PHRASE);
  assertEquals([...bytes.subarray(0, 14)], [
    0x4d,
    0x54,
    0x68,
    0x64,
    0,
    0,
    0,
    6,
    0,
    1,
    0,
    3,
    0,
    PPQ,
  ]);
  assertEquals(readMidiHeader(bytes), { format: 1, tracks: 3, ppq: PPQ, trackChunks: 3 });
  const file = readMidiFile(bytes);
  const [conductor, tine, bass] = file.tracks;
  const meta = (type: number) => conductor.filter((event) => event.metaType === type);
  assertEquals(meta(0x58).map((event) => event.data), [[3, 2, 24, 8]]);
  assertEquals(meta(0x51).map((event) => [event.tick, event.data]), [
    [0, [0x09, 0x27, 0xc0]],
    [3 * PPQ, [0x0a, 0x2c, 0x2b]],
  ]);
  assertEquals(tine[0].metaType, 0x03);
  assertEquals(new TextDecoder().decode(new Uint8Array(tine[0].data)), "tine");
  const programs = bass.filter((event) => (event.status & 0xf0) === 0xc0);
  assertEquals(programs.map((event) => [event.tick, event.status, event.data[0]]), [
    [0, 0xc1, 32],
    [3 * PPQ, 0xc1, 33],
  ]);
  for (const track of file.tracks) {
    const end = track[track.length - 1];
    assertEquals([end.tick, end.metaType], [6 * PPQ, 0x2f]);
  }
  const notes = readMidiNotes(file);
  assertEquals(notes.length, 6);
  assertEquals(notes[0], {
    track: 1,
    channel: 0,
    tick: 0,
    durationTicks: PPQ,
    note: 72,
    velocity: 90,
  });
  assertEquals(notes.filter((note) => note.channel === 1).map((note) => note.note), [48, 53]);
});

Deno.test("format 0 merges the conductor and every channel into one track", () => {
  const bytes = encodeMidi({ ...PHRASE, format: 0 });
  assertEquals(readMidiHeader(bytes), { format: 0, tracks: 1, ppq: PPQ, trackChunks: 1 });
  const file = readMidiFile(bytes);
  assertEquals(file.tracks.length, 1);
  assertEquals(readMidiNotes(file).map((note) => [note.channel, note.note]), [
    [0, 72],
    [1, 48],
    [0, 76],
    [0, 79],
    [0, 77],
    [1, 53],
  ]);
});

Deno.test("running status omits repeated status bytes; the notes stay the same", () => {
  // Note offs as velocity-0 note ons share the note on status, so running status applies to both.
  const withRunning = encodeMidi({ ...PHRASE, noteOffAsZeroVelocity: true });
  const without = encodeMidi({ ...PHRASE, noteOffAsZeroVelocity: true, runningStatus: false });
  const plainOffs = readMidiFile(encodeMidi(PHRASE));
  assertEquals(readMidiNotes(plainOffs), readMidiNotes(readMidiFile(withRunning)));
  assert(withRunning.length < without.length, `${withRunning.length} < ${without.length}`);
  const running = readMidiFile(withRunning);
  const plain = readMidiFile(without);
  assert(running.statusBytes[1] < plain.statusBytes[1]);
  assertEquals(readMidiNotes(running), readMidiNotes(plain));
});

Deno.test("note offs as note on with velocity 0 decode to the same notes", () => {
  const zero = encodeMidi({ ...PHRASE, noteOffAsZeroVelocity: true });
  const file = readMidiFile(zero);
  assert(!file.tracks.flat().some((event) => (event.status & 0xf0) === 0x80));
  assertEquals(readMidiNotes(file), readMidiNotes(readMidiFile(encodeMidi(PHRASE))));
});

Deno.test("overlapping notes of one key pair first on, first off; repeated keys end before restarting", () => {
  const bytes = encodeMidi({
    format: 0,
    ppq: PPQ,
    tracks: [{
      channel: 9,
      notes: [
        { tick: 0, durationTicks: 2 * PPQ, note: 38, velocity: 100 },
        { tick: PPQ, durationTicks: 2 * PPQ, note: 38, velocity: 60 },
        { tick: 3 * PPQ, durationTicks: PPQ, note: 38, velocity: 40 },
        { tick: 4 * PPQ, durationTicks: PPQ, note: 38, velocity: 30 },
      ],
    }],
  });
  const notes = readMidiNotes(readMidiFile(bytes));
  assertEquals(notes.map((note) => [note.tick, note.durationTicks, note.velocity]), [
    [0, 2 * PPQ, 100],
    [PPQ, 2 * PPQ, 60],
    [3 * PPQ, PPQ, 40],
    [4 * PPQ, PPQ, 30],
  ]);
});

Deno.test("the same spec always gives the same bytes", () => {
  assertEquals(encodeMidi(PHRASE), encodeMidi(structuredClone(PHRASE)));
});

Deno.test("values out of range are RangeErrors", () => {
  const one = (note: Partial<MidiFileSpec["tracks"][0]["notes"][0]>, channel = 0) =>
    encodeMidi({
      format: 0,
      ppq: PPQ,
      tracks: [{
        channel,
        notes: [{ tick: 0, durationTicks: 1, note: 60, velocity: 64, ...note }],
      }],
    });
  assertThrows(() => one({ note: 128 }), RangeError);
  assertThrows(() => one({ velocity: 0 }), RangeError);
  assertThrows(() => one({ durationTicks: 0 }), RangeError);
  assertThrows(() => one({ tick: -1 }), RangeError);
  assertThrows(() => one({}, 16), RangeError);
  assertThrows(() => encodeMidi({ format: 0, ppq: 0x8000, tracks: [] }), RangeError);
  assertThrows(
    () =>
      encodeMidi({
        format: 0,
        ppq: PPQ,
        timeSignatures: [{ numerator: 3, denominator: 3 }],
        tracks: [],
      }),
    RangeError,
  );
});
