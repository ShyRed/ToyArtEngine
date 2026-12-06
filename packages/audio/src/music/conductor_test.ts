/**
 * The conductor on the fake context (M15 contract §5, §14.1 rows 2 and 5): layer gains change only
 * on bar boundaries, a section switch waits for the next boundary, sections chain and end, and a
 * stems score and a notes score get identical per-layer gain timelines.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { MusicScore } from "@toyart/procgen";
import type { FakeAudioBufferSourceNode } from "../../testing.ts";
import { conductorHarness, layerTimelines } from "./conductor_test_support.ts";
import { notesScore, stemsScore } from "./music_test_support.ts";

/** Score start: beat 0 at 0.1 s; 120 BPM gives 2 s bars, so boundaries sit at 0.1 + 2k. */
const START_S = 0.1;

/** True when `timeS` is a bar boundary of the test clock (or the 1 ms interrupt gap after one). */
function onBoundary(timeS: number): boolean {
  const bars = (timeS - START_S) / 2;
  return Math.abs(bars - Math.round(bars)) < 1e-9;
}

/** Starts `score` at START_S after preparing its notes. */
async function started(score: MusicScore) {
  const harness = conductorHarness();
  await harness.bank.prepare(score, 1);
  const run = harness.conductor.start({
    score,
    startS: START_S,
    fadeS: 0,
    volumeDb: 0,
    generation: 1,
  });
  return { ...harness, run };
}

/** Raises the intensity mid-bar in steps: 0.5 at 1.0 s, 1 at 5.3 s, 0 at 9.7 s. */
function intensityScript(controls: { intensity: number }) {
  return (timeS: number) => {
    if (Math.abs(timeS - 1) < 1e-9) controls.intensity = 0.5;
    if (Math.abs(timeS - 5.3) < 1e-9) controls.intensity = 1;
    if (Math.abs(timeS - 9.7) < 1e-9) controls.intensity = 0;
  };
}

Deno.test("raising the intensity adds layers only on bar boundaries", async () => {
  const { run, controls, runUntil, notes, changes } = await started(notesScore());
  runUntil(16, 0.025, intensityScript(controls));
  for (const timeline of layerTimelines(run)) {
    for (const event of timeline as { time: number }[]) {
      assert(onBoundary(event.time), `gain event at ${event.time} is on a boundary`);
    }
  }
  const layerChanges = changes.filter((change) => change.kind === "layer");
  assertEquals(
    layerChanges.map((change) => [change.name, change.on, change.bar]),
    [
      ["base", true, 0],
      ["melody", true, 1], // raised at 1.0 s, mid bar 0
      ["sparkle", true, 3], // raised at 5.3 s, mid bar 2
      ["melody", false, 5], // lowered at 9.7 s, mid bar 4
      ["sparkle", false, 5],
    ],
  );
  for (const change of changes) assertAlmostEquals(change.atS, change.barTimeS, 1e-9);
  const firstMelody = notes.find((note) => note.layer === "melody")!;
  assertAlmostEquals(firstMelody.timeS, START_S + 2, 1e-9, "melody notes start on its boundary");
  const firstSparkle = notes.find((note) => note.layer === "sparkle")!;
  assertAlmostEquals(firstSparkle.timeS, START_S + 6, 1e-9);
});

Deno.test("setSection mid-bar switches notes and stems on the next boundary", async () => {
  const notesRun = await started(notesScore());
  notesRun.runUntil(0.7);
  assertEquals(notesRun.conductor.setSection("B"), "scheduled");
  notesRun.runUntil(4);
  const base = notesRun.notes.filter((note) => note.layer === "base");
  const firstB = base.find((note) => note.note === 49)!;
  assertAlmostEquals(firstB.timeS, START_S + 2, 1e-9, "B's first note on bar 1");
  const inB = (timeS: number) => timeS >= START_S + 2 && timeS < START_S + 4;
  assert(base.every((note) => note.note !== 48 || !inB(note.timeS)), "no A note in bar 1");
  assertEquals(base.filter((note) => inB(note.timeS)).length, 4);
  assertEquals(notesRun.run.sectionAt(START_S + 2.5), "B");
  assertEquals(notesRun.run.sectionAt(START_S + 4.5), "A", "B is one bar and returns to A");

  const stemsRun = await started(stemsScore());
  stemsRun.runUntil(0.7);
  stemsRun.conductor.setSection("B");
  stemsRun.runUntil(4);
  const sources = stemsRun.context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  const bySource = (id: string) =>
    sources.filter((s) => s.buffer === stemsRun.stems.get(id) as never);
  assertEquals(bySource("audio.b-base").map((s) => s.startedAt), [START_S + 2]);
  assertEquals(bySource("audio.a-base")[0].stoppedAt, START_S + 2);
  assertAlmostEquals(bySource("audio.a-base")[0].loopEnd, 4, 1e-9, "A loops over 2 bars");
});

Deno.test("setSection: the heard section is a no-op, an unknown one is reported", async () => {
  const { conductor, runUntil } = await started(notesScore());
  runUntil(0.5);
  assertEquals(conductor.setSection("A"), "same");
  assertEquals(conductor.setSection("Z"), "unknown");
  assertEquals(conductor.setSection("B"), "scheduled");
  assertEquals(conductor.setSection("A"), "scheduled", "a later request replaces the pending one");
});

Deno.test("a looping section keeps its stems; next: null ends the score", async () => {
  const looping = await started(stemsScore());
  looping.runUntil(9);
  const sources = looping.context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(sources.length, 3, "one stem per layer, looping on");
  const once: MusicScore = {
    ...notesScore("once"),
    sections: [{ ...notesScore().sections[0], next: null }],
  };
  const ending = await started(once);
  ending.runUntil(4.3);
  assertEquals(ending.conductor.current, null, "ended after its 2 bars");
  assertEquals(ending.run.heardUntilS, START_S + 4);
});

Deno.test("stems stop where their section ends when a different one follows or the score ends", async () => {
  const chained: MusicScore = {
    ...stemsScore("chained"),
    sections: [
      { ...stemsScore().sections[0], next: "B" },
      { ...stemsScore().sections[1], next: null },
    ],
  };
  const { context, stems, runUntil, conductor } = await started(chained);
  runUntil(7);
  assertEquals(conductor.current, null, "A (2 bars) then B (1 bar), then the end");
  const sources = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(sources.length, 6);
  for (const source of sources) {
    const inA = [...stems].some(([id, buffer]) =>
      id.startsWith("audio.a-") && buffer === source.buffer as never
    );
    const segmentEnd = inA ? START_S + 4 : START_S + 6;
    assertAlmostEquals(source.stoppedAt!, segmentEnd, 1e-9);
  }
});

Deno.test("stems scheduled after a stall start at the offset the clock has reached", async () => {
  const { context, conductor } = await started(stemsScore());
  context.setTime(0.6); // the first pass comes 0.5 s after the score's start
  conductor.pass();
  const sources = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(sources.length, 3);
  for (const source of sources) {
    assertEquals(source.startedAt, 0.6);
    assertAlmostEquals(source.startOffset, 0.5, 1e-9);
  }
});

Deno.test("fadeOutAll also fades a run that a synced start fades out only on a later bar", async () => {
  const first = await started(notesScore());
  const { conductor, context, runUntil, run } = first;
  runUntil(3);
  const next = conductor.start({
    score: notesScore("next"),
    startS: START_S + 4, // its bar: the first run fades from there
    fadeS: 1,
    volumeDb: 0,
    generation: 2,
  });
  assertEquals(run.fade.levelAt(3.5), 1, "before the stop the first run plays on to bar 2");
  conductor.fadeOutAll(context.currentTime, 0);
  assertEquals(run.fade.levelAt(3.01), 0, "silenced now");
  assertEquals(next.fade.levelAt(START_S + 4.5), 0, "the next run never starts");
  const later = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource")
    .filter((source) => source.startedAt! > 3);
  assert(later.length > 0, "notes were scheduled ahead");
  assert(later.every((source) => source.stoppedAt === 0), "they are cancelled");
  runUntil(7.5);
  assertEquals(conductor.runs.length, 0, "both runs end and are dropped");
});

Deno.test("a looping score with a tempo change plays it again on every pass", async () => {
  // A (2 bars at 120 BPM: 4 s) → B (1 bar at 60 BPM: 4 s) → A again: one pass lasts 8 s.
  const looping: MusicScore = {
    ...notesScore("tempo"),
    tempoChanges: [{ beat: 8, bpm: 60 }],
    sections: [
      { ...notesScore().sections[0], next: "B" },
      { ...notesScore().sections[1], next: "A" },
    ],
  };
  const { notes, runUntil } = await started(looping);
  runUntil(9.6);
  const passTwo = notes.filter((note) => note.layer === "base" && note.timeS >= START_S + 8);
  assertEquals(
    passTwo.map((note) => Math.round((note.timeS - START_S) * 1000) / 1000).slice(0, 3),
    [8, 8.5, 9],
    "pass two plays its first bars at 120 BPM again",
  );
});

Deno.test("a stems score and a notes score get identical layer gain timelines", async () => {
  const withNotes = await started(notesScore());
  const withStems = await started(stemsScore());
  const overrides = (controls: { overrides: Map<string, boolean> }) => (timeS: number) => {
    if (Math.abs(timeS - 7.2) < 1e-9) controls.overrides.set("sparkle", true);
    if (Math.abs(timeS - 11.6) < 1e-9) controls.overrides.delete("sparkle");
  };
  for (const harness of [withNotes, withStems]) {
    const intensity = intensityScript(harness.controls);
    const override = overrides(harness.controls);
    harness.runUntil(18, 0.025, (timeS) => {
      intensity(timeS);
      override(timeS);
    });
  }
  assertEquals(layerTimelines(withNotes.run), layerTimelines(withStems.run));
  assert(layerTimelines(withNotes.run).every((timeline) => timeline.length > 0));
});
