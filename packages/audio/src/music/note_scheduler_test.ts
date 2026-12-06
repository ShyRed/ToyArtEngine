/**
 * The lookahead scheduler (M15 contract §6.4, §14.1 row 6): a 100 ms main-thread stall leaves no
 * late note, a longer one counts its late notes, missing zones count as missed, and sustain notes
 * release at their length.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import type { MusicNote, MusicScore } from "@toyart/procgen";
import { DEFAULT_NOTE_RELEASE_MS, MUSIC_LOOKAHEAD_S } from "../audio_constants.ts";
import type { FakeAudioBufferSourceNode } from "../../testing.ts";
import { conductorHarness } from "./conductor_test_support.ts";
import { testInstrument } from "./music_test_support.ts";

/** Eighth notes over 4 bars at 120 BPM (one every 0.25 s) in layer `base`. */
function eighthScore(instrument = "piano"): MusicScore {
  const notes: MusicNote[] = Array.from({ length: 32 }, (_, i) => ({
    beat: i / 2,
    length: 0.5,
    note: 60,
    velocity: 0.8,
    instrument,
  }));
  return {
    name: "eighths",
    bpm: 120,
    beatsPerBar: 4,
    layers: [{ name: "base", threshold: 0 }],
    sections: [{ name: "A", bars: 4, notes: { base: notes } }],
  };
}

async function playing(score: MusicScore, instruments = [testInstrument("piano")]) {
  const harness = conductorHarness(instruments);
  await harness.bank.prepare(score, 1);
  harness.conductor.start({ score, startS: 0.1, fadeS: 0, volumeDb: 0, generation: 1 });
  return harness;
}

Deno.test("a 100 ms stall leaves no late note: every note starts at its exact time", async () => {
  const { context, runUntil, counters, conductor } = await playing(eighthScore());
  conductor.pass();
  runUntil(1);
  context.advance(0.1); // the main thread stalls: no pass for 100 ms
  runUntil(3);
  assertEquals(counters.late, 0);
  const sources = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(sources.length, counters.scheduled);
  sources.forEach((source, i) => assertAlmostEquals(source.startedAt!, 0.1 + i * 0.25, 1e-9));
  const lastTime = 0.1 + (sources.length - 1) * 0.25;
  assertEquals(lastTime >= 3 && lastTime < 3 + MUSIC_LOOKAHEAD_S, true, "scheduled ahead");
});

Deno.test("a stall longer than the lookahead starts the overdue notes at once, counted late", async () => {
  const { context, runUntil, counters, conductor } = await playing(eighthScore());
  conductor.pass();
  runUntil(1);
  context.advance(0.55); // to 1.55 s: the note at 1.35 s is overdue
  conductor.pass();
  assertEquals(counters.late, 1);
  const late = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource")
    .filter((source) => source.startedAt === context.currentTime);
  assertEquals(late.length, counters.late);
  runUntil(2);
});

Deno.test("a 1 s stall drops notes later than the lookahead instead of starting them at once", async () => {
  const { context, runUntil, counters, conductor } = await playing(eighthScore());
  conductor.pass();
  runUntil(1);
  const before = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource").length;
  context.advance(1); // to 2 s: notes at 1.35 .. 1.85 s are overdue
  conductor.pass();
  const started = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource").slice(before);
  const atOnce = started.filter((source) => source.startedAt === context.currentTime);
  assertEquals(atOnce.length, 1, "only the note at 1.85 s (within 0.3 s) starts late");
  assertEquals(counters.late, 1);
  assertEquals(counters.missed, 2, "the notes at 1.35 and 1.6 s are dropped");
  assertEquals(started.every((source) => source.startedAt! >= context.currentTime), true);
});

Deno.test("notes of an unknown instrument or an unrendered zone count as missed", () => {
  const harness = conductorHarness();
  const score = eighthScore("harp");
  harness.conductor.start({ score, startS: 0.1, fadeS: 0, volumeDb: 0, generation: 1 });
  harness.runUntil(1);
  assertEquals(harness.counters.scheduled, 0);
  assertEquals(harness.counters.missed, 5, "notes at 0.1 .. 1.1 s are within the window by 1 s");
});

Deno.test("sustain notes hold for their length, then release", async () => {
  const flute = testInstrument("piano", { sustain: true });
  const { context, runUntil } = await playing(eighthScore(), [flute]);
  runUntil(0.2);
  const [first] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertAlmostEquals(first.stoppedAt!, 0.1 + 0.25 + DEFAULT_NOTE_RELEASE_MS / 1000, 1e-9);
});
