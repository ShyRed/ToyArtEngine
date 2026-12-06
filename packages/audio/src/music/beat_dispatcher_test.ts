/**
 * Beat listeners (M15 contract §4.4, §14.1 row 3 unit part) with fake timers and output
 * timestamps: each beat once and in order at its heard time, stalls deliver late beats at once,
 * section events, throwing listeners and timers cleared while stopped.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { MusicBeatEvent, MusicSectionEvent } from "../audio_api.ts";
import {
  createFakeAudioContext,
  createFakeTimers,
  FAKE_PERFORMANCE_ORIGIN_MS,
} from "../../testing.ts";
import { BeatDispatcher } from "./beat_dispatcher.ts";
import { conductorHarness } from "./conductor_test_support.ts";
import { HeardClock } from "./heard_time.ts";
import { MusicClock } from "./music_clock.ts";
import { captureLogger, notesScore } from "./music_test_support.ts";
import { MusicTimeline } from "./music_timeline.ts";

function setup(timeline = new MusicTimeline()) {
  const context = createFakeAudioContext({ outputLatency: 0.02 });
  const source = { running: true, nextBeatAfter: timeline.nextBeatAfter.bind(timeline) };
  const heard = new HeardClock(context, () => context.performanceNow());
  const fake = createFakeTimers(context);
  const log = captureLogger();
  const dispatcher = new BeatDispatcher(source, heard, fake, log);
  const beats: (MusicBeatEvent & { firedMs: number })[] = [];
  const listen = () =>
    dispatcher.onBeat((event) => beats.push({ ...event, firedMs: context.performanceNow() }));
  /** Performance time at which audio time `atS` is heard (20 ms output latency). */
  const heardMs = (atS: number) => FAKE_PERFORMANCE_ORIGIN_MS + (atS + 0.02) * 1000;
  return { context, timeline, source, dispatcher, fake, log, beats, listen, heardMs };
}

Deno.test("each beat is delivered once, in order, at its heard time", () => {
  const { timeline, fake, beats, listen, heardMs, dispatcher } = setup();
  timeline.addTrack(new MusicClock(0.1, 120, 4), 0.1);
  listen();
  fake.runUntil(heardMs(10));
  assertEquals(beats.map((beat) => beat.beat), Array.from({ length: 20 }, (_, i) => i));
  for (const beat of beats) {
    assertAlmostEquals(beat.firedMs, heardMs(beat.atS), 1e-6);
    assertAlmostEquals(beat.lateMs, 0, 1e-6);
  }
  assertEquals(beats[4].downbeat, true);
  assertEquals([beats[5].bar, beats[5].beatInBar, beats[5].downbeat], [1, 1, false]);
  assert(dispatcher.armed);
});

Deno.test("beats missed in a stall are delivered at once with their lateness", () => {
  const { timeline, fake, beats, listen, heardMs } = setup();
  timeline.addTrack(new MusicClock(0.1, 120, 4), 0.1);
  listen();
  fake.blockedUntilMs = heardMs(2.2);
  fake.runUntil(heardMs(3));
  assertEquals(beats.map((beat) => beat.beat), [0, 1, 2, 3, 4, 5]);
  assertEquals(beats.slice(0, 5).every((beat) => beat.firedMs === heardMs(2.2)), true);
  assertAlmostEquals(beats[4].lateMs, 100, 1e-6);
  assertAlmostEquals(beats[0].lateMs, 2100, 1e-6);
  assertAlmostEquals(beats[5].lateMs, 0, 1e-6, "back on time after the stall");
});

Deno.test("a section switch calls section listeners before the beat", async () => {
  const harness = conductorHarness();
  const score = notesScore();
  await harness.bank.prepare(score, 1);
  const run = harness.conductor.start({ score, startS: 0.1, fadeS: 0, volumeDb: 0, generation: 1 });
  const timeline = new MusicTimeline();
  timeline.addRun(run);
  const { fake, dispatcher, heardMs, context } = setup(timeline);
  const order: string[] = [];
  const sections: MusicSectionEvent[] = [];
  dispatcher.onSection((event) => {
    sections.push({ ...event });
    order.push(`section ${event.section}`);
  });
  dispatcher.onBeat((event) => order.push(`beat ${event.beat}`));
  harness.context.setTime(0.5);
  harness.conductor.setSection("B");
  fake.runUntil(heardMs(2.2));
  // Subscribed while A plays: the first section event is the next change.
  assertEquals(sections, [{ section: "B", previous: "A", bar: 1, atS: 2.1 }]);
  assertEquals(order.slice(0, 6), ["beat 0", "beat 1", "beat 2", "beat 3", "section B", "beat 4"]);
  assert(context.currentTime > 2);
});

Deno.test("a throwing listener is logged and the others still run", () => {
  const { timeline, fake, beats, listen, heardMs, dispatcher, log } = setup();
  timeline.addTrack(new MusicClock(0.1, 120, 4), 0.1);
  dispatcher.onBeat(() => {
    throw new Error("boom");
  });
  listen();
  fake.runUntil(heardMs(0.6));
  assertEquals(beats.length, 2);
  assertEquals(log.messages.length, 2);
});

Deno.test("timers are cleared while the clock does not run or nobody listens", () => {
  const { timeline, source, dispatcher, fake, listen } = setup();
  timeline.addTrack(new MusicClock(0, 120, 4), 0);
  const unsubscribe = listen();
  assert(dispatcher.armed);
  source.running = false;
  dispatcher.refresh();
  assertEquals(dispatcher.armed, false);
  assertEquals(fake.pending.size, 0);
  source.running = true;
  dispatcher.refresh();
  assert(dispatcher.armed);
  unsubscribe();
  assertEquals(dispatcher.armed, false);
});

Deno.test("a far beat is armed 20 ms ahead first, then with a short timeout for the rest", () => {
  const { timeline, fake, beats, listen, heardMs } = setup();
  const delays: number[] = [];
  const setTimeout = fake.setTimeout;
  fake.setTimeout = (callback, delayMs) => {
    delays.push(delayMs);
    return setTimeout(callback, delayMs);
  };
  timeline.addTrack(new MusicClock(0.1, 120, 4), 0.1);
  listen();
  fake.runUntil(heardMs(0.6));
  assertEquals(beats.map((beat) => beat.beat), [0, 1]);
  // Beat 1 is 500 ms after beat 0: 480 ms first, then the last 20 ms minus the 1 ms lead.
  const afterFirst = delays.slice(delays.findIndex((delay) => Math.round(delay) === 480));
  assertEquals(afterFirst.slice(0, 2).map((delay) => Math.round(delay)), [480, 19]);
});
