/**
 * `__toyart.audio.music` (M15 contract §11.3): the note and change rings, the beat log with the
 * expected heard time from a fresh output timestamp, `started()` for each kind of request, the
 * music calls and the stall.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertRejects } from "@std/assert";
import {
  type AudioResource,
  EMPTY_MUSIC_STATS,
  type MusicBeatEvent,
  type MusicChangeRecord,
  type MusicNoteRecord,
  type MusicRecordListeners,
} from "@toyart/audio";
import { musicAreaSeed } from "@toyart/procgen/music";
import type { AutomationGuard } from "../automation_style.ts";
import { loadAudioLazy } from "./audio_lazy_types.ts";
import { createMusicAutomation } from "./automation_music.ts";
import type {} from "../open_world/streamed_chunk.ts"; // ComponentTypes of the engine graph
import {
  BeatLog,
  MusicRecords,
  outputTimestampClock,
  RECENT_MUSIC_CHANGES,
  RECENT_MUSIC_NOTES,
} from "./music_records.ts";

const guard: AutomationGuard = (_method, fn) => fn();

function note(i: number): MusicNoteRecord {
  return { instrument: "musicBox", note: 60 + (i % 12), velocity: 0.5, layer: "melody", timeS: i };
}

function change(i: number): MusicChangeRecord {
  return { kind: "layer", name: "melody", on: true, atS: i, bar: i, barTimeS: i };
}

Deno.test("the rings keep the last 128 notes and 64 changes, oldest first, as copies", () => {
  const records = new MusicRecords();
  assertEquals(records.notes(), []);
  const reused = note(0);
  for (let i = 0; i < RECENT_MUSIC_NOTES + 5; i++) {
    Object.assign(reused, note(i));
    records.pushNote(reused);
  }
  for (let i = 0; i < RECENT_MUSIC_CHANGES + 3; i++) records.pushChange(change(i));
  const notes = records.notes();
  assertEquals(notes.length, RECENT_MUSIC_NOTES);
  assertEquals(notes[0].timeS, 5);
  assertEquals(notes.at(-1)!.timeS, RECENT_MUSIC_NOTES + 4);
  assertEquals(records.changes().length, RECENT_MUSIC_CHANGES);
  assertEquals(records.changes()[0], change(3));
});

Deno.test("the beat log maps each beat through a fresh output timestamp", () => {
  let now = 1000;
  let stamps = 0;
  const context = {
    currentTime: 2,
    getOutputTimestamp: () => {
      stamps++;
      return { contextTime: 1.9, performanceTime: now - 5 };
    },
  };
  const log = new BeatLog(outputTimestampClock(context, () => now));
  log.listener({ beat: 4, atS: 2 } as MusicBeatEvent);
  now = 1500;
  log.listener({ beat: 5, atS: 2.5 } as MusicBeatEvent);
  assertEquals(stamps, 2);
  const entries = log.entries();
  assertEquals(entries.map((entry) => [entry.beat, entry.atS, entry.firedPerfMs]), [
    [4, 2, 1000],
    [5, 2.5, 1500],
  ]);
  assertAlmostEquals(entries[0].expectedPerfMs, 995 + 100, 1e-6);
  assertAlmostEquals(entries[1].expectedPerfMs, 1495 + 600, 1e-6);
  // Without a running output: currentTime minus the output latency.
  const quiet = outputTimestampClock({ currentTime: 3, outputLatency: 0.1 }, () => 50);
  assertAlmostEquals(quiet.heardPerfMs(3), 50 + 100, 1e-6);
});

/** A stand-in `audio` Resource with a music API that records calls. */
function fakeAudio() {
  const calls: string[] = [];
  let listeners: MusicRecordListeners = {};
  const beatListeners = new Set<(event: MusicBeatEvent) => void>();
  const music = {
    intensity: 0,
    score: null as string | null,
    section: null as string | null,
    playing: false,
    clock: {
      running: false,
      bpm: 120,
      beatsPerBar: 4,
      beat: 1.5,
      onBeat(listener: (event: MusicBeatEvent) => void) {
        beatListeners.add(listener);
        return () => beatListeners.delete(listener);
      },
    },
    layers: () => [{ name: "base", active: true, override: null, threshold: 0 }],
    playStyle: (style: string, options: unknown) =>
      calls.push(`playStyle ${style} ${JSON.stringify(options)}`),
    playMidi: (id: string) => calls.push(`playMidi ${id}`),
    playScore: (name: string) => calls.push(`playScore ${name}`),
    setSection: (name: string) => calls.push(`setSection ${name}`),
  };
  const audio = {
    state: "running",
    music,
    runtime: { context: { currentTime: 0 } },
    stats: () => ({ music: { ...EMPTY_MUSIC_STATS, source: "score" } }),
    onMusicRecord(next: MusicRecordListeners) {
      listeners = next;
      return () => {};
    },
  } as unknown as AudioResource;
  return { audio, music, calls, beatListeners, listeners: () => listeners };
}

Deno.test("records notes and changes and forwards the music calls", async () => {
  await loadAudioLazy();
  const fake = fakeAudio();
  const automation = createMusicAutomation(fake.audio, guard);
  fake.listeners().note!(note(1));
  fake.listeners().change!(change(2));
  assertEquals(automation.recentNotes(), [note(1)]);
  assertEquals(automation.changes(), [change(2)]);
  automation.setIntensity(0.6);
  automation.setSection("B");
  automation.playMidi("midi.shop-tune");
  assertEquals(fake.music.intensity, 0.6);
  assertEquals(fake.calls, ["setSection B", "playMidi midi.shop-tune"]);
  assertEquals(automation.state().source, "score");
  assertEquals(automation.state().bpm, 0, "no tempo while the clock does not run");
  fake.music.clock.running = true;
  assertEquals(automation.state().bpm, 120);
  assertEquals(automation.state().layers[0].name, "base");
});

Deno.test("started() waits for the score the request names", async () => {
  await loadAudioLazy();
  const fake = fakeAudio();
  const automation = createMusicAutomation(fake.audio, guard);
  automation.playStyle("cozy-village", { area: "meadow" });
  const started = automation.started();
  let done = false;
  started.then(() => done = true);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assertEquals(done, false);
  fake.music.score = `style:cozy-village#${musicAreaSeed(0, "meadow")}`;
  fake.music.clock.running = true;
  await started;
  automation.playScore("score.toy-band-stems");
  fake.music.score = "score.toy-band-stems";
  await automation.started();
  assert(fake.calls[0].startsWith("playStyle cozy-village"));
});

Deno.test("startBeatLog records onBeat calls until stopBeatLog", async () => {
  await loadAudioLazy();
  const fake = fakeAudio();
  const automation = createMusicAutomation(fake.audio, guard);
  assertEquals(automation.stopBeatLog(), []);
  automation.startBeatLog();
  assertEquals(fake.beatListeners.size, 1);
  for (const listener of fake.beatListeners) listener({ beat: 3, atS: 0 } as MusicBeatEvent);
  const entries = automation.stopBeatLog();
  assertEquals(fake.beatListeners.size, 0);
  assertEquals(entries.map((entry) => entry.beat), [3]);
  const before = performance.now();
  automation.stall(20);
  assert(performance.now() - before >= 20);
});

Deno.test("started() without a running runtime rejects once the timeout passes", async () => {
  await loadAudioLazy();
  const fake = fakeAudio();
  const automation = createMusicAutomation(fake.audio, guard);
  const realNow = performance.now.bind(performance);
  let offset = 0;
  performance.now = () => realNow() + offset;
  try {
    automation.playScore("never");
    const started = automation.started();
    await new Promise((resolve) => setTimeout(resolve, 0)); // the deadline is set
    offset = 30_000;
    await assertRejects(() => started, Error, "did not start within 20 s");
  } finally {
    performance.now = realNow;
  }
});

Deno.test("started() also waits until the score's start (its first section) is heard", async () => {
  await loadAudioLazy();
  const fake = fakeAudio();
  const context = (fake.audio.runtime as unknown as { context: { currentTime: number } }).context;
  const automation = createMusicAutomation(fake.audio, guard);
  automation.playScore("next");
  // The conductor scheduled the start 0.5 s ahead: the score is current, its start not heard.
  fake.listeners().change!({
    kind: "section",
    name: "A",
    on: true,
    atS: 0.5,
    bar: 0,
    barTimeS: 0.5,
  });
  fake.music.score = "next";
  fake.music.clock.running = true;
  let done = false;
  const started = automation.started().then(() => done = true);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assertEquals(done, false, "the previous music is still heard");
  context.currentTime = 0.6;
  await started;
});
