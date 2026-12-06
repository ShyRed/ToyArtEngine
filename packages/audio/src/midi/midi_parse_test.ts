/**
 * `parseMidi` (M15 contract §8.3, §14.1): formats 0 and 1, running status, tempo changes, note on
 * with velocity 0, overlapping keys, programs, skipped events and every TAE9811 case.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { getLogger, isToyArtError } from "@toyart/core";
import { MIDI_MAX_BYTES, MIDI_MAX_NOTES } from "../audio_constants.ts";
import { parseMidi } from "./midi_parse.ts";
import { beatsPerBarOf } from "./midi_track.ts";
import {
  chunk,
  concatBytes,
  midiEvent as ev,
  midiFile,
  type TimedEvent,
  trackBody,
} from "./testing/midi_fixture.ts";

/** Asserts TAE9811 and returns its details (reason, offset). */
function assertInvalid(bytes: Uint8Array, reasonPart: string): { reason: string; offset: number } {
  let caught: unknown;
  try {
    parseMidi(bytes, { source: "midi.test" });
  } catch (error) {
    caught = error;
  }
  assert(isToyArtError(caught, "TAE9811"), `expected TAE9811, got ${caught}`);
  const details = caught.details as { source: string; reason: string; offset: number };
  assertEquals(details.source, "midi.test");
  assert(details.reason.includes(reasonPart), `"${details.reason}" lacks "${reasonPart}"`);
  assert(caught.message.includes(`byte ${details.offset}`));
  return details;
}

const SCALE: TimedEvent[] = [
  { delta: 0, event: ev.noteOn(0, 60, 100) },
  { delta: 48, event: ev.noteOff(0, 60) },
  { delta: 0, event: ev.noteOn(0, 62, 90) },
  { delta: 48, event: ev.noteOff(0, 62) },
];

Deno.test("format 0: notes in ticks, the default tempo and bar", () => {
  const song = parseMidi(midiFile({ ppq: 96, tracks: [trackBody(SCALE)] }));
  assertEquals(song.format, 0);
  assertEquals(song.ppq, 96);
  assertEquals(song.tempos, [{ tick: 0, bpm: 120 }]);
  assertEquals(song.beatsPerBar, 4);
  assertEquals(song.notes, [
    { tick: 0, durationTicks: 48, channel: 0, note: 60, velocity: 100, program: 0 },
    { tick: 48, durationTicks: 48, channel: 0, note: 62, velocity: 90, program: 0 },
  ]);
  assertEquals(song.lengthTicks, 96);
});

Deno.test("running status gives the same song as explicit status bytes", () => {
  const events: TimedEvent[] = [
    { delta: 0, event: ev.noteOn(1, 60, 80) },
    { delta: 0, event: ev.noteOn(1, 64, 80) },
    { delta: 96, event: ev.noteOn(1, 60, 0) },
    { delta: 0, event: ev.noteOn(1, 64, 0) },
  ];
  const plain = trackBody(events);
  const running = trackBody(events, { runningStatus: true });
  assert(running.length < plain.length, "running status drops status bytes");
  const a = parseMidi(midiFile({ tracks: [plain] }));
  const b = parseMidi(midiFile({ tracks: [running] }));
  assertEquals(b, a);
  assertEquals(a.notes.map((n) => [n.note, n.durationTicks]), [[60, 96], [64, 96]]);
});

Deno.test("format 1: tempo track, programs across tracks, tempo change, sort order", () => {
  const conductor = trackBody([
    { delta: 0, event: ev.tempo(100) },
    { delta: 0, event: ev.timeSignature(3, 2) },
    { delta: 288, event: ev.tempo(150) },
  ]);
  const melody = trackBody([
    { delta: 0, event: ev.program(2, 10) },
    { delta: 0, event: ev.noteOn(2, 84, 127) },
    { delta: 96, event: ev.noteOff(2, 84) },
    { delta: 96, event: ev.program(2, 13) },
    { delta: 0, event: ev.noteOn(2, 72, 64) },
    { delta: 96, event: ev.noteOff(2, 72) },
  ]);
  const drums = trackBody([
    { delta: 0, event: ev.noteOn(9, 36, 100) },
    { delta: 10, event: ev.noteOff(9, 36) },
  ]);
  const song = parseMidi(midiFile({ ppq: 96, tracks: [conductor, melody, drums] }));
  assertEquals(song.format, 1);
  assertEquals(song.beatsPerBar, 3);
  assertEquals(song.tempos.length, 2);
  assertAlmostEquals(song.tempos[0].bpm, 100, 1e-3);
  assertEquals(song.tempos[1].tick, 288);
  assertAlmostEquals(song.tempos[1].bpm, 150, 1e-3);
  assertEquals(
    song.notes.map((n) => [n.tick, n.channel, n.note, n.program]),
    [[0, 2, 84, 10], [0, 9, 36, 0], [192, 2, 72, 13]],
  );
  assertEquals(song.lengthTicks, 288);
});

Deno.test("a first tempo after tick 0 gets the 120 BPM default before it", () => {
  const body = trackBody([...SCALE, { delta: 0, event: ev.tempo(90) }]);
  const song = parseMidi(midiFile({ tracks: [body] }));
  assertEquals(song.tempos[0], { tick: 0, bpm: 120 });
  assertEquals(song.tempos[1].tick, 96);
});

Deno.test("note on with velocity 0 ends a note; overlapping keys end first on, first off", () => {
  const body = trackBody([
    { delta: 0, event: ev.noteOn(0, 60, 100) },
    { delta: 10, event: ev.noteOn(0, 60, 50) },
    { delta: 10, event: ev.noteOn(0, 60, 0) }, // ends the first (tick 0)
    { delta: 30, event: ev.noteOff(0, 60) }, // ends the second (tick 10)
    { delta: 0, event: ev.noteOff(0, 61) }, // no note on: ignored
  ]);
  const song = parseMidi(midiFile({ tracks: [body] }));
  assertEquals(song.notes.map((n) => [n.tick, n.durationTicks, n.velocity]), [
    [0, 20, 100],
    [10, 40, 50],
  ]);
});

Deno.test("notes still on at the end of their track end there", () => {
  const body = trackBody([
    { delta: 0, event: ev.noteOn(0, 60, 100) },
    { delta: 50, event: ev.text("held") },
  ]);
  const song = parseMidi(midiFile({ tracks: [body] }));
  assertEquals(song.notes[0].durationTicks, 50);
});

Deno.test("a track without end-of-track ends at its chunk end", () => {
  const body = trackBody(SCALE, { endOfTrack: false });
  assertEquals(parseMidi(midiFile({ tracks: [body] })).notes.length, 2);
});

Deno.test("sysex, text, controllers, pitch bend, aftertouch and unknown chunks are skipped", () => {
  const body = trackBody([
    { delta: 0, event: ev.sysex([0x7e, 0x7f, 0x09, 0x01]) },
    { delta: 0, event: ev.text("toy tune") },
    { delta: 0, event: ev.controller(0, 7, 100) },
    { delta: 0, event: ev.pitchBend(0, 9000) },
    { delta: 0, event: ev.aftertouch(0, 30) },
    ...SCALE,
  ]);
  const extra = chunk("XFIH", new Uint8Array([1, 2, 3]));
  const song = parseMidi(midiFile({ format: 0, tracks: [body], extraChunks: [extra] }));
  assertEquals(song.notes.map((n) => n.note), [60, 62]);
});

Deno.test("later time signatures are ignored and logged at debug", () => {
  const body = trackBody([
    { delta: 0, event: ev.timeSignature(6, 3) },
    ...SCALE,
    { delta: 0, event: ev.timeSignature(4, 2) },
  ]);
  const debug: string[] = [];
  const log = { ...getLogger("midi-test"), debug: (message: string) => debug.push(message) };
  const song = parseMidi(midiFile({ tracks: [body] }), { log });
  assertEquals(song.beatsPerBar, 3, "6/8 is three quarter-note beats");
  assert(debug.some((message) => message.includes("time signature")));
});

Deno.test("beatsPerBarOf counts quarter notes, rounded into 1..12", () => {
  assertEquals(beatsPerBarOf(3, 2), 3);
  assertEquals(beatsPerBarOf(4, 2), 4);
  assertEquals(beatsPerBarOf(2, 1), 4);
  assertEquals(beatsPerBarOf(6, 3), 3);
  assertEquals(beatsPerBarOf(1, 4), 1);
  assertEquals(beatsPerBarOf(32, 2), 12);
});

Deno.test("TAE9811: not a MIDI file, bad header, format 2, SMPTE, no tracks", () => {
  assertEquals(assertInvalid(new Uint8Array([1, 2, 3]), "MThd").offset, 0);
  assertEquals(assertInvalid(new TextEncoder().encode("RIFF0000WAVE"), "MThd").offset, 0);
  const shortHeader = concatBytes([chunk("MThd", new Uint8Array([0, 0, 0, 1]))]);
  assertEquals(assertInvalid(shortHeader, "header is 4 bytes").offset, 4);
  const track = trackBody(SCALE);
  assertEquals(assertInvalid(midiFile({ format: 2, tracks: [track] }), "format 2").offset, 8);
  assertInvalid(midiFile({ format: 7, tracks: [track] }), "unknown format 7");
  assertInvalid(midiFile({ format: 0, tracks: [track, track] }), "format 0 holds one track");
  assertEquals(
    assertInvalid(midiFile({ division: 0xe728, tracks: [track] }), "SMPTE").offset,
    12,
  );
  assertInvalid(midiFile({ division: 0, tracks: [track] }), "division of 0");
  assertInvalid(midiFile({ format: 1, tracks: [] }), "no tracks");
  assertInvalid(midiFile({ format: 1, trackCount: 3, tracks: [track, track] }), "announces 3");
});

Deno.test("TAE9811: truncated chunks and events name the byte offset", () => {
  const whole = midiFile({ tracks: [trackBody(SCALE)] });
  const cut = whole.subarray(0, whole.length - 5);
  const details = assertInvalid(cut, "truncated");
  assertEquals(details.offset, 22, "the MTrk body starts after the 14-byte header and 8 bytes");
  // A chunk whose length is right but whose last event is cut short.
  const brokenBody = new Uint8Array([0x00, 0x90, 60]); // note on without its velocity
  assertInvalid(midiFile({ tracks: [brokenBody] }), "truncated");
  // A running-status data byte with no status before it.
  assertEquals(
    assertInvalid(midiFile({ tracks: [new Uint8Array([0x00, 60, 100])] }), "running status")
      .offset,
    23,
  );
  assertInvalid(midiFile({ tracks: [new Uint8Array([0x00, 0xf4])] }), "unexpected status");
  assertInvalid(midiFile({ tracks: [new Uint8Array([0x81, 0x81, 0x81, 0x81, 0x01])] }), "4 bytes");
});

Deno.test("TAE9811: more than MIDI_MAX_NOTES notes or a file over 1 MiB", () => {
  const events: TimedEvent[] = [];
  for (let i = 0; i <= MIDI_MAX_NOTES; i++) {
    events.push({ delta: 0, event: ev.noteOn(0, 60, 100) });
    events.push({ delta: 1, event: ev.noteOff(0, 60) });
  }
  assertInvalid(midiFile({ tracks: [trackBody(events, { runningStatus: true })] }), "20000");
  const big = new Uint8Array(MIDI_MAX_BYTES + 1);
  big.set(midiFile({ tracks: [trackBody(SCALE)] }));
  assertEquals(assertInvalid(big, "1 MiB").offset, MIDI_MAX_BYTES);
});

Deno.test("parseMidi without options names the file generically", () => {
  const error = assertThrows(() => parseMidi(new Uint8Array(0)));
  assert(isToyArtError(error, "TAE9811"));
  assert(error.message.startsWith("MIDI file:") || error.message.includes("MIDI file:"));
});
