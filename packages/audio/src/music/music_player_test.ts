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
