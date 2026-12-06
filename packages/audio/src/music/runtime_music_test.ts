/**
 * The runtime's music object on the fake context (M15 contract §9.2, §9.3): track ↔ score
 * handover on bar boundaries, `stop`, a style continuation that keeps the groove and the clock,
 * a score requested before the unlock, `playMidi` through injected parsers, and the Music Clock.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import type { MusicScore } from "@toyart/procgen";
import {
  createFakeAudioContext,
  createFakeTimers,
  type FakeAudioBufferSourceNode,
} from "../../testing.ts";
import type { MusicBeatEvent } from "../audio_api.ts";
import { createAudioRuntime } from "../runtime/audio_runtime.ts";
import { memoryClips, stubSources } from "../runtime/runtime_test_support.ts";
import type { MidiParsers } from "./midi_scores.ts";
import { fakeProcgenMusic, notesScore, recordingRenderer } from "./music_test_support.ts";

const TRACK = {
  bus: "music" as const,
  loop: true,
  bpm: 120,
  beatsPerBar: 4,
};

/** A runtime with a 10 s track `audio.day` at 120 BPM (2 s bars), fake timers and procgen. */
function setup(options: { readonly midi?: MidiParsers } = {}) {
  const context = createFakeAudioContext({ decodedDuration: () => 10 });
  const timers = createFakeTimers(context);
  const procgen = fakeProcgenMusic();
  const notes: { note: number; timeS: number }[] = [];
  const runtime = createAudioRuntime(context.asContext(), {
    createSources: stubSources([]),
    createOfflineContext: null,
    clips: memoryClips({ "audio.day": { settings: TRACK } }),
    music: {
      loadProcgenMusic: () => Promise.resolve(procgen),
      noteRenderer: recordingRenderer(context, 0.5),
      timers,
      performanceNow: () => context.performanceNow(),
      midi: options.midi,
    },
    onMusicNote: (record) => notes.push({ note: record.note, timeS: record.timeS }),
  });
  /** Moves the clock in scheduler steps, running due timers and the per-Frame update. */
  const runUntil = (untilS: number) => {
    while (context.currentTime < untilS - 1e-9) {
      timers.runUntilAudioTime(Math.min(untilS, context.currentTime + 0.025));
      runtime.music.update();
    }
  };
  return { context, timers, procgen, notes, runtime, runUntil };
}

/** Lets the request chain (module load, resolve, prepare) settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

const firstNoteAfter = (notes: readonly { timeS: number }[], afterS: number) =>
  Math.min(...notes.filter((note) => note.timeS >= afterS).map((note) => note.timeS));

Deno.test("a score requested over a track starts on the track's next bar and fades it out", async () => {
  const { context, notes, runtime, runUntil } = setup();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0 });
  await settle();
  const [day] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(day.startedAt, 0);
  context.setTime(0.5);
  runtime.music.playScore(notesScore(), { fadeS: 1 });
  await settle();
  assertEquals(runtime.music.score, "notes");
  assertEquals(runtime.music.track, null);
  runUntil(2.2);
  assertAlmostEquals(firstNoteAfter(notes, 0), 2, 1e-9, "the track's next bar");
  assertAlmostEquals(day.stoppedAt!, 3, 1e-9, "faded from the bar over 1 s");
  assertEquals(runtime.stats().music.source, "score");
});

Deno.test("a track requested over a score starts on the score's next bar", async () => {
  const { context, runtime, runUntil } = setup();
  runtime.setRunning(true);
  runtime.music.playScore(notesScore(), { fadeS: 0 });
  await settle();
  runUntil(0.7); // the score started at 0.1 (MUSIC_START_DELAY_S): bars at 2.1, 4.1, ...
  runtime.music.play("audio.day", { fadeS: 1 });
  await settle();
  const day = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource")
    .find((source) => source.loop && source.buffer?.duration === 10)!;
  assertAlmostEquals(day.startedAt!, 2.1, 1e-9);
  assertEquals(runtime.music.score, null);
  assertEquals(runtime.music.track, "audio.day");
  runUntil(2.2);
  assertAlmostEquals(runtime.music.clock.bpm, 120, 1e-9, "the track's clock");
});

Deno.test("stop fades the score; afterwards nothing plays and the clock stops", async () => {
  const { notes, runtime, runUntil } = setup();
  runtime.setRunning(true);
  runtime.music.playScore(notesScore(), { fadeS: 0 });
  await settle();
  runUntil(1);
  assert(runtime.music.playing);
  assert(runtime.music.clock.running);
  runtime.music.stop({ fadeS: 0.5 });
  assertEquals(runtime.music.playing, false);
  const count = notes.length;
  runUntil(6);
  assert(notes.every((note, i) => i < count || note.timeS < 1.5), "no notes after the fade");
  assertEquals(runtime.music.clock.running, false);
  assertEquals(runtime.stats().music.source, "none");
});

Deno.test("a new song of the playing style keeps its groove and switches on the bar", async () => {
  const { procgen, runtime, runUntil } = setup();
  runtime.setRunning(true);
  runtime.music.playStyle("test-style", { seed: 1 });
  await settle();
  assertEquals(runtime.music.score, "song-1");
  runUntil(1);
  const beatBefore = runtime.music.clock.beat;
  runtime.music.playStyle("test-style", { seed: 2, fadeS: 3 });
  await settle();
  assertEquals(procgen.songs[1].overrides, { bpm: 120, key: "C", scale: "major" });
  assertEquals(runtime.music.score, "song-2");
  runUntil(2.5);
  // The clock kept counting from the first song's start: beat = (t − 0.1) · 2.
  assert(runtime.music.clock.beat > beatBefore);
  assertAlmostEquals(runtime.music.clock.timeOfBeat(8), 0.1 + 4, 1e-6);
});

Deno.test("a score requested before the unlock prepares and starts when the context runs", async () => {
  const { context, notes, runtime, runUntil } = setup();
  runtime.music.playScore(notesScore(), { fadeS: 0 });
  await settle();
  assertEquals(runtime.music.score, null);
  assertEquals(notes.length, 0);
  context.setTime(5);
  runtime.setRunning(true);
  assertEquals(runtime.music.score, "notes");
  runUntil(5.3);
  assertAlmostEquals(firstNoteAfter(notes, 0), 5.1, 1e-9);
});

Deno.test("playMidi parses bytes through the MIDI parsers; other strings throw TAE9813", async () => {
  const parsed: Uint8Array[] = [];
  const midi: MidiParsers = {
    parseMidi: (bytes) => {
      parsed.push(bytes);
      return { format: 0, ticksPerBeat: 480, tracks: [] } as never;
    },
    midiToScore: (_song, options): MusicScore => ({
      ...notesScore(),
      name: options?.name ?? "midi",
    }),
  };
  const { runtime } = setup({ midi });
  runtime.setRunning(true);
  runtime.music.playMidi(new Uint8Array([0x4d, 0x54]), { fadeS: 0 });
  await settle();
  assertEquals(parsed.length, 1);
  assert(runtime.music.score?.startsWith("midi:"), "named after the bytes");
  const error = assertThrows(() => runtime.music.playMidi("audio.day"));
  assert(isToyArtError(error) && error.code === "TAE9813");
});

Deno.test("a second playMidi with different bytes plays the second file", async () => {
  const midi: MidiParsers = {
    parseMidi: () => ({ format: 0, ticksPerBeat: 480, tracks: [] }) as never,
    midiToScore: (_song, options): MusicScore => ({
      ...notesScore(),
      name: options?.name ?? "midi",
    }),
  };
  const { runtime, runUntil } = setup({ midi });
  runtime.setRunning(true);
  runtime.music.playMidi(new Uint8Array([0x4d, 0x54, 1]), { fadeS: 0 });
  await settle();
  const first = runtime.music.score;
  runUntil(1);
  runtime.music.playMidi(new Uint8Array([0x4d, 0x54, 2]), { fadeS: 0 });
  await settle();
  const second = runtime.music.score;
  assert(first !== null && second !== null);
  assert(first !== second, `${second} replaces ${first}`);
});

Deno.test("redefining a Toy Instrument mid-score renders its notes again", async () => {
  const { runtime, runUntil, procgen } = setup();
  runtime.setRunning(true);
  runtime.music.playScore(notesScore(), { fadeS: 0 });
  await settle();
  runUntil(1);
  const missedBefore = runtime.stats().music.missed;
  runtime.music.defineInstrument({ ...procgen.TOY_INSTRUMENTS.piano, doc: "Redefined." });
  await settle();
  runUntil(3);
  assertEquals(runtime.stats().music.missed, missedBefore, "every note is ready again");
});

Deno.test("intensity is clamped; setSection on an unknown name changes nothing", async () => {
  const { runtime } = setup();
  runtime.music.intensity = 4;
  assertEquals(runtime.music.intensity, 1);
  runtime.music.intensity = Number.NaN;
  assertEquals(runtime.music.intensity, 0);
  runtime.setRunning(true);
  runtime.music.playScore(notesScore(), { fadeS: 0 });
  await settle();
  const logs = captureLogs();
  try {
    runtime.music.setSection("nope");
  } finally {
    logs.dispose();
  }
  assertEquals(logs.records.map((record) => record.code), ["TAE9810"]);
  assertEquals(runtime.music.layers().map((layer) => layer.name), ["base", "melody", "sparkle"]);
  runtime.music.setLayer("sparkle", true);
  assertEquals(runtime.music.layers()[2].override, true);
});

Deno.test("clock.onBeat hears every beat once and in order", async () => {
  const { runtime, runUntil } = setup();
  const beats: number[] = [];
  runtime.music.clock.onBeat((event: MusicBeatEvent) => beats.push(event.beat));
  runtime.setRunning(true);
  runtime.music.playScore(notesScore(), { fadeS: 0 });
  await settle();
  runUntil(2.15);
  assertEquals(beats, [0, 1, 2, 3, 4]);
});
