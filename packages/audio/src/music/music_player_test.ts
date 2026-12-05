/**
 * The music player on the fake context (M14 contract §8): loop points, bar-synced crossfades with
 * equal-power curves, the before-unlock rule, TAE9804 and `positionS`.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import type { FakeAudioBufferSourceNode, FakeGainNode } from "../../testing.ts";
import { flush, memoryClips, testRuntime } from "../runtime/runtime_test_support.ts";

const SETTINGS = {
  bus: "music" as const,
  loop: true,
  bpm: 120,
  beatsPerBar: 4,
  loopStartBar: 1,
  loopEndBar: 3,
};

/** A runtime with two 10 s tracks at 120 BPM (2 s bars). */
function setup() {
  const clips = memoryClips({
    "audio.day": { settings: SETTINGS },
    "audio.night": { settings: SETTINGS },
  });
  const test = testRuntime({ clips, contextOptions: { decodedDuration: () => 10 } });
  return { ...test, clips };
}

/** The fade gain a source feeds. */
const fadeOf = (source: FakeAudioBufferSourceNode) => [...source.outputs][0] as FakeGainNode;

Deno.test("a track loops between its bar loop points on the music bus", async () => {
  const { context, runtime } = setup();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0 });
  await flush();
  const [source] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(source.loop, true);
  assertEquals(source.loopStart, 2);
  assertEquals(source.loopEnd, 6);
  assert(fadeOf(source).reaches(runtime.mixer.busInput("music") as never));
  assertEquals(runtime.music.track, "audio.day");
  assertEquals(runtime.music.playing, true);
  context.setTime(7); // 7 s in: wrapped to 2 + (7 − 2) % 4 = 3
  assertAlmostEquals(runtime.music.positionS, 3, 1e-9);
});

Deno.test("the next track starts on the next bar with an equal-power crossfade", async () => {
  const { context, runtime } = setup();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0 });
  await flush();
  context.setTime(0.5);
  runtime.music.play("audio.night", { fadeS: 1 });
  await flush();
  const [day, night] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(night.startedAt, 2, "next bar of the day track");
  assertEquals(day.stoppedAt, 3, "after the fade");
  const dayFade = fadeOf(day).gain;
  const nightFade = fadeOf(night).gain;
  assertAlmostEquals(dayFade.valueAt(1.9), 1, 1e-6);
  assertAlmostEquals(nightFade.valueAt(2), 0, 1e-6);
  // Equal power: the squares sum to 1 through the fade.
  for (const t of [2.25, 2.5, 2.75]) {
    assertAlmostEquals(dayFade.valueAt(t) ** 2 + nightFade.valueAt(t) ** 2, 1, 0.02);
  }
  assertAlmostEquals(nightFade.valueAt(3), 1, 1e-6);
  assertEquals(runtime.music.track, "audio.night");
});

Deno.test("sync now starts at once; playing the current track again is a no-op", async () => {
  const { context, runtime } = setup();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0 });
  await flush();
  runtime.music.play("audio.day");
  await flush();
  assertEquals(context.nodesOf("bufferSource").length, 1);
  context.setTime(0.5);
  runtime.music.play("audio.night", { sync: "now", fadeS: 0.5 });
  await flush();
  assertEquals(context.nodesOf<FakeAudioBufferSourceNode>("bufferSource")[1].startedAt, 0.5);
});

Deno.test("music requested before the unlock starts at the unlock", async () => {
  const { context, runtime } = setup();
  runtime.music.play("audio.day");
  await flush();
  assertEquals(context.nodesOf("bufferSource").length, 0);
  assertEquals(runtime.music.track, "audio.day");
  runtime.setRunning(true);
  assertEquals(context.nodesOf("bufferSource").length, 1);
});

Deno.test("stop fades out; sfx and feel references fail with TAE9804", async () => {
  const { context, runtime } = setup();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0 });
  await flush();
  context.setTime(1);
  runtime.music.stop({ fadeS: 0.5 });
  assertEquals(runtime.music.playing, false);
  assertEquals(Number.isNaN(runtime.music.positionS), true);
  assertEquals(context.nodesOf<FakeAudioBufferSourceNode>("bufferSource")[0].stoppedAt, 1.5);
  for (const ref of ["sfx.boing", "feel.jump"]) {
    const error = assertThrows(() => runtime.music.play(ref));
    assertEquals(isToyArtError(error) && error.code, "TAE9804");
  }
});

/** A runtime with three 10 s tracks at 120 BPM (2 s bars). */
function setupThree() {
  const clips = memoryClips({
    "audio.day": { settings: SETTINGS },
    "audio.night": { settings: SETTINGS },
    "audio.dusk": { settings: SETTINGS },
  });
  return testRuntime({ clips, contextOptions: { decodedDuration: () => 10 } });
}

Deno.test("a second change within one bar keeps the audible track until the bar", async () => {
  const { context, runtime } = setupThree();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0 });
  await flush();
  context.setTime(0.5);
  runtime.music.play("audio.night", { fadeS: 1 });
  await flush();
  context.setTime(1);
  runtime.music.play("audio.dusk", { fadeS: 1 });
  await flush();
  const [day, night, dusk] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(night.stoppedAt, 1, "the never-heard night track is dropped");
  assertEquals(dusk.startedAt, 2, "dusk still starts on the day track's next bar");
  assertEquals(day.stoppedAt, 3, "day fades out from the bar, not at once");
  const dayFade = fadeOf(day).gain;
  const duskFade = fadeOf(dusk).gain;
  assertAlmostEquals(dayFade.valueAt(1.5), 1, 1e-6, "no cut before the bar");
  assertAlmostEquals(dayFade.valueAt(1.99), 1, 1e-6);
  for (const t of [2.25, 2.5, 2.75]) {
    assertAlmostEquals(dayFade.valueAt(t) ** 2 + duskFade.valueAt(t) ** 2, 1, 0.02);
  }
  assertEquals(runtime.music.track, "audio.dusk");
});

Deno.test("stop before a synced start drops the scheduled track and fades the audible one", async () => {
  const { context, runtime } = setup();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0 });
  await flush();
  context.setTime(0.5);
  runtime.music.play("audio.night", { fadeS: 1 });
  await flush();
  context.setTime(1);
  runtime.music.stop({ fadeS: 0.5 });
  const [day, night] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(runtime.music.playing, false);
  assertEquals(night.stoppedAt, 1, "never heard: stopped at once");
  assertEquals(day.stoppedAt, 1.5, "the audible track fades from now");
  const dayFade = fadeOf(day).gain;
  assertAlmostEquals(dayFade.valueAt(1), 1, 1e-6);
  assertAlmostEquals(dayFade.valueAt(1.5), 0, 1e-6);
});

Deno.test("reusing a channel that is still fading out ramps it from its level, no step", async () => {
  const { context, runtime } = setupThree();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0 });
  await flush();
  context.setTime(0.5);
  runtime.music.play("audio.night", { sync: "now", fadeS: 1 });
  await flush();
  const [day] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  const dayFade = fadeOf(day).gain;
  context.setTime(0.75);
  const level = dayFade.valueAt(0.75);
  assert(level > 0.5 && level < 1, `day is mid fade-out (${level})`);
  runtime.music.play("audio.dusk", { sync: "now", fadeS: 1 });
  await flush();
  const dusk = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource")[2];
  assertAlmostEquals(dayFade.valueAt(0.75), level, 1e-6, "no jump at the change");
  assertAlmostEquals(dayFade.valueAt(0.775), level / 2, 1e-6, "a short linear release");
  assertAlmostEquals(dayFade.valueAt(0.8), 0, 1e-6);
  assertAlmostEquals(day.stoppedAt!, 0.8, 1e-9);
  assert(dusk.startedAt! > 0.8, "dusk starts after the release");
  assertEquals(fadeOf(dusk), fadeOf(day), "the channel is reused");
});

Deno.test("a track with loop false ends: playing turns false and the track plays again", async () => {
  const { context, runtime } = setup();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0, loop: false });
  await flush();
  assertEquals(runtime.music.playing, true);
  context.setTime(10.5);
  assertEquals(runtime.music.playing, false);
  assertEquals(runtime.music.track, null);
  assert(Number.isNaN(runtime.music.positionS));
  runtime.music.play("audio.day", { fadeS: 0, loop: false });
  await flush();
  assertEquals(context.nodesOf("bufferSource").length, 2, "the same track starts again");
  assertEquals(runtime.music.playing, true);
});

Deno.test("a buffer that arrives after dispose starts nothing", async () => {
  const { context, runtime } = setup();
  runtime.setRunning(true);
  runtime.music.play("audio.day", { fadeS: 0 });
  runtime.dispose();
  await flush();
  assertEquals(context.nodesOf("bufferSource").length, 0);
});
