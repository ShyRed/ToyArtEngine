/**
 * The offline measurements of automation (M14 contract §5.3, §5.5, §16.4): the RMS and channel
 * difference helpers, the ducking scene (the muted voice still ducks music by 6 dB from 1 s to
 * 2 s through the voice pool) and the mono scene, built on the fake context. The real offline
 * renders run in the browser e2e (`measureDucking`, `measureMono`).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createFakeAudioContext, type FakeAudioParam } from "@toyart/audio/testing";
import { gainToDb } from "@toyart/audio/runtime";
import {
  buildDuckingScene,
  buildMonoScene,
  maxChannelDifference,
  rmsDb,
} from "./offline_measure.ts";
import { summarizeSamples } from "./sample_summary.ts";

Deno.test("rmsDb measures a window; silence is -Infinity", () => {
  const rate = 100;
  const samples = new Float32Array(200);
  for (let i = 100; i < 200; i++) samples[i] = i % 2 === 0 ? 0.5 : -0.5;
  assertEquals(rmsDb(samples, rate, 0, 1), -Infinity);
  assertAlmostEquals(rmsDb(samples, rate, 1, 2), 20 * Math.log10(0.5), 1e-6);
});

Deno.test("maxChannelDifference and summarizeSamples", () => {
  assertAlmostEquals(
    maxChannelDifference(new Float32Array([0, 0.5, -0.2]), new Float32Array([0, 0.1, 0.2])),
    0.4,
    1e-6,
  );
  const summary = summarizeSamples(new Float32Array([0, -0.75, 0.5]));
  assertEquals(summary.length, 3);
  assertEquals(summary.peak, 0.75);
  assertEquals(typeof summary.hash, "string");
  assertEquals(summarizeSamples(new Float32Array([0, -0.75, 0.5])).hash, summary.hash);
});

Deno.test("the ducking scene holds the music duck at -6 dB while the muted voice plays", () => {
  const context = createFakeAudioContext();
  const runtime = buildDuckingScene(context.asContext());
  const duck = runtime.mixer.bus("music").duck!.gain as unknown as FakeAudioParam;
  assertAlmostEquals(gainToDb(duck.valueAt(0.5)), 0, 1e-6);
  assertAlmostEquals(gainToDb(duck.valueAt(1.5)), -6, 0.05);
  assert(gainToDb(duck.valueAt(2.6)) > -0.3, "released after the voice");
  assertEquals(runtime.mixer.bus("voice").muted, true);
  assertEquals(context.nodesOf("bufferSource").length, 2, "music and the voice play");
});

Deno.test("the mono scene switches the master mono stage", () => {
  for (const mono of [true, false]) {
    const context = createFakeAudioContext();
    const mixer = buildMonoScene(context.asContext(), mono);
    assertEquals(mixer.master.monoStage.channelCount, mono ? 1 : 2);
    assertEquals(mixer.master.monoStage.channelCountMode, mono ? "explicit" : "max");
  }
});
