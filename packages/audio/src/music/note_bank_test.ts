/**
 * The note bank (M15 contract §6.3): Pitch Zones and octave folding, one render per zone and drum
 * piece, unknown instruments and the least-recently-used eviction.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { deriveSeed } from "@toyart/core";
import type { MusicScore, ToyInstrument } from "@toyart/procgen";
import { MUSIC_BANK_MAX_BUFFERS, NOTE_SAMPLE_RATE } from "../audio_constants.ts";
import { createFakeAudioContext } from "../../testing.ts";
import { foldNote, NoteBank, type NoteVoice, pitchZone } from "./note_bank.ts";
import {
  captureLogger,
  instrumentTable,
  recordingRenderer,
  testDrumPiece,
  testDrums,
  testInstrument,
} from "./music_test_support.ts";

/** A one-section score with these notes of instrument `piano`. */
function scoreOf(notes: readonly number[], instrument = "piano", name = "s"): MusicScore {
  return {
    name,
    bpm: 120,
    beatsPerBar: 4,
    layers: [{ name: "base", threshold: 0 }],
    sections: [{
      name: "A",
      bars: 4,
      notes: {
        base: notes.map((note, i) => ({ beat: i, length: 1, note, velocity: 1, instrument })),
      },
    }],
  };
}

function setup(instruments: readonly ToyInstrument[] = [testInstrument("piano"), testDrums()]) {
  const context = createFakeAudioContext();
  const renderer = recordingRenderer(context);
  const log = captureLogger();
  const bank = new NoteBank({
    renderer,
    log,
    instrument: instrumentTable(instruments),
    drumPiece: testDrumPiece,
  });
  const voice: NoteVoice = { buffer: null, playbackRate: 1, instrument: null };
  return { bank, renderer, log, voice };
}

Deno.test("notes fold by octaves into the range and pick the nearest zone", () => {
  assertEquals(foldNote(40, 48, 72), 52);
  assertEquals(foldNote(85, 48, 72), 61);
  assertEquals(foldNote(10, 60, 64), 60, "a range under an octave clamps");
  assertEquals(pitchZone(48, 48, 60), 48);
  assertEquals(pitchZone(49, 48, 60), 48);
  assertEquals(pitchZone(50, 48, 60), 51);
  assertEquals(pitchZone(100, 48, 60), 84, "kept within base + 24");
});

Deno.test("prepare renders each needed zone once at the note sample rate", async () => {
  const { bank, renderer, voice } = setup();
  await bank.prepare(scoreOf([48, 49, 50, 62, 86]), 1);
  // 48, 49 → zone 48; 50 → 51; 62 → 63; 86 folds to 62 → 63.
  assertEquals(renderer.renders.map((r) => r.pitchScale), [
    2 ** (-12 / 12),
    2 ** (-9 / 12),
    2 ** (3 / 12),
  ]);
  assertEquals(renderer.renders[0].sampleRate, NOTE_SAMPLE_RATE);
  assertEquals(renderer.renders[0].seed, deriveSeed(0, "note", "piano", 48));
  assertEquals(bank.count, 3);
  assertEquals(bank.voice("piano", 62, voice), "ready");
  assertAlmostEquals(voice.playbackRate, 2 ** (-1 / 12), 1e-12);
  assertEquals(bank.voice("piano", 66, voice), "notReady", "zone 66 was never prepared");
  await bank.prepare(scoreOf([48]), 2);
  assertEquals(renderer.renders.length, 3, "cached");
});

Deno.test("drum kits render one buffer per piece, played by percussion key", async () => {
  const { bank, renderer, voice } = setup();
  await bank.prepare(scoreOf([36, 38, 42, 44], "drums"), 1);
  assertEquals(renderer.renders.map((r) => r.preset), [
    "drums-kick",
    "drums-snare",
    "drums-shaker",
  ]);
  assertEquals(bank.voice("drums", 46, voice), "ready");
  assertEquals(voice.playbackRate, 1);
});

Deno.test("an unknown instrument logs TAE9810 once and its notes are skipped", async () => {
  const { bank, renderer, log, voice } = setup();
  await bank.prepare(scoreOf([60, 62], "harp"), 1);
  assertEquals(bank.voice("harp", 60, voice), "unknown");
  assertEquals(renderer.renders.length, 0);
  assertEquals(log.messages.filter((m) => m.includes("TAE9810")).length, 1);
});

Deno.test("past the buffer cap, zones of other scores are evicted first", async () => {
  const instruments = Array.from(
    { length: 25 },
    (_, i) => testInstrument(`i${i}`, { range: [36, 84] }),
  );
  const { bank } = setup(instruments);
  const notes = Array.from({ length: 17 }, (_, i) => 36 + i * 3); // 17 zones each
  for (let i = 0; i < 24; i++) {
    bank.retain(i, i - 1);
    await bank.prepare(scoreOf(notes, `i${i}`, `s${i}`), i);
  }
  assert(bank.count > MUSIC_BANK_MAX_BUFFERS - 17, "nearly full");
  bank.retain(24, 23);
  await bank.prepare(scoreOf(notes, "i24", "s24"), 24);
  bank.retain(24, 23);
  await bank.prepare(scoreOf([36], "i24", "s24"), 24); // eviction runs on prepare
  assert(bank.count <= MUSIC_BANK_MAX_BUFFERS);
  const voice: NoteVoice = { buffer: null, playbackRate: 1, instrument: null };
  assertEquals(bank.voice("i24", 36, voice), "ready", "the current score keeps its zones");
  assertEquals(bank.voice("i23", 36, voice), "ready", "the previous score keeps its zones");
  assertEquals(bank.voice("i0", 36, voice), "notReady", "the oldest score lost its zones");
});
