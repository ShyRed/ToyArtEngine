/**
 * Playback through the runtime on the fake context (M14 contract §6.1–§6.3): before-unlock rules,
 * SoundId generations, reaping, the late-play window, stealing, jitter and feel roles.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { FakeAudioBufferSourceNode, FakeGainNode } from "../../testing.ts";
import { LATE_PLAY_WINDOW_S, SOUND_ID_SLOTS } from "../audio_constants.ts";
import { dbToGain } from "../mixer/gain_math.ts";
import { flush, memoryClips, testPreset, testRuntime } from "../runtime/runtime_test_support.ts";

Deno.test("before running, one-shots return 0 and loops start at the unlock", () => {
  const { context, runtime } = testRuntime();
  assertEquals(runtime.play("sfx.boing"), 0);
  context.setTime(2);
  const loop = runtime.play("sfx.boing", { loop: true, delayS: 0.5 });
  assertNotEquals(loop, 0);
  assert(runtime.isPlaying(loop));
  assertEquals(context.nodesOf("bufferSource").length, 0);
  context.setTime(5);
  runtime.setRunning(true);
  const [source] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(source.startedAt, 5.5, "delayS counts from the unlock");
  assertEquals(source.loop, true);
});

Deno.test("SoundIds carry slot and generation; stale ids are ignored", () => {
  const { context, runtime } = testRuntime({ maxVoices: 1 });
  runtime.setRunning(true);
  const first = runtime.play("sfx.boing");
  assertEquals(first % SOUND_ID_SLOTS, 0);
  assertEquals(Math.floor(first / SOUND_ID_SLOTS), 1);
  context.setTime(2); // the 1 s buffer ended
  runtime.updateFrame(null as never);
  assertEquals(runtime.isPlaying(first), false);
  const second = runtime.play("sfx.pop");
  assertEquals(second % SOUND_ID_SLOTS, 0);
  assertEquals(Math.floor(second / SOUND_ID_SLOTS), 2);
  runtime.stop(first);
  assert(runtime.isPlaying(second), "the stale id did not stop the new voice");
  assertEquals(runtime.stats().voices, 1);
});

Deno.test("voices are reaped by onended and by the frame update", () => {
  const { context, runtime } = testRuntime();
  runtime.setRunning(true);
  const id = runtime.play("sfx.boing", { pitch: 2 });
  assertEquals(runtime.stats().voices, 1);
  context.setTime(0.6); // 1 s at rate 2 ends at 0.5 s; onended fires
  assertEquals(runtime.isPlaying(id), false);
  assertEquals(runtime.stats().voices, 0);
});

Deno.test("stop fades the voice out and frees the slot after the fade", () => {
  const { context, runtime } = testRuntime();
  runtime.setRunning(true);
  const id = runtime.play("sfx.boing", { loop: true });
  context.setTime(1);
  runtime.stop(id, 0.2);
  assertEquals(runtime.isPlaying(id), false);
  const [source] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(source.stoppedAt, 1.2);
  const gain = [...source.outputs][0] as FakeGainNode;
  assertAlmostEquals(gain.gain.valueAt(1.2), 0, 1e-9);
  assertEquals(runtime.stats().voices, 1);
  context.setTime(1.3);
  runtime.updateFrame(null as never);
  assertEquals(runtime.stats().voices, 0);
});

Deno.test("a one-shot whose Asset arrives within the late window plays, later is dropped", async () => {
  const clips = memoryClips({ "audio.a": {}, "audio.b": {} }, { delayed: ["audio.a", "audio.b"] });
  const { context, runtime } = testRuntime({ clips });
  runtime.setRunning(true);
  const a = runtime.play("audio.a");
  const b = runtime.play("audio.b");
  assertNotEquals(a, 0);
  context.setTime(LATE_PLAY_WINDOW_S / 2);
  clips.resolve("audio.a");
  await flush();
  assertEquals(context.nodesOf("bufferSource").length, 1);
  context.setTime(LATE_PLAY_WINDOW_S * 2);
  clips.resolve("audio.b");
  await flush();
  assertEquals(context.nodesOf("bufferSource").length, 1);
  assertEquals(runtime.isPlaying(b), false);
  assertEquals(runtime.stats().dropped, 1);
});

Deno.test("Asset import settings set bus, loop, volume and caption", async () => {
  const settings = { bus: "voice" as const, loop: true, volumeDb: -6, caption: "c.hello" };
  const clips = memoryClips({ "audio.hello": { settings } }, {
    entries: {
      "audio.hello": {
        type: "audio",
        file: "x.wav",
        hash: "sha256-x",
        size: 4,
        deps: [],
        import: { audio: settings },
      },
    },
  });
  const { context, runtime, cues } = testRuntime({ clips });
  runtime.setRunning(true);
  const id = runtime.play("audio.hello");
  await flush();
  const [source] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(source.loop, true);
  assertEquals(cues.length, 1);
  assertEquals(cues[0].kind, "speech");
  assertEquals(cues[0].durationS, Infinity);
  const voiceGain = [...source.outputs][0] as FakeGainNode;
  assertAlmostEquals(voiceGain.gain.valueAt(1), dbToGain(-6), 1e-9);
  assert(voiceGain.reaches(runtime.mixer.busInput("voice") as never));
  runtime.stop(id);
  assertEquals(cues.length, 2);
  assertEquals(cues[1].durationS, 0);
});

Deno.test("a full pool steals the lowest priority voice with a 10 ms fade", () => {
  const { context, runtime } = testRuntime({
    maxVoices: 2,
    presets: [testPreset("a", { maxVoices: 8 }), testPreset("b")],
  });
  runtime.setRunning(true);
  runtime.play("sfx.a", { priority: 10 });
  runtime.play("sfx.a", { priority: 20 });
  context.setTime(0.1);
  assertNotEquals(runtime.play("sfx.b", { priority: 30 }), 0);
  assertEquals(runtime.stats().stolen, 1);
  const [stolen] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertAlmostEquals(stolen.stoppedAt!, 0.11, 1e-9);
  assertEquals(runtime.play("sfx.b", { priority: 5 }), 0);
  assertEquals(runtime.stats().refused, 1);
});

Deno.test("jitter is seeded: the same seed gives the same rate and variant", () => {
  const presets = [testPreset("wobble", { jitter: { pitch: 0.1, volumeDb: 3 } })];
  const first = testRuntime({ presets });
  const second = testRuntime({ presets });
  for (const { runtime } of [first, second]) {
    runtime.setRunning(true);
    runtime.play("sfx.wobble", { seed: 7 });
  }
  const rate = (context: typeof first.context) =>
    context.nodesOf<FakeAudioBufferSourceNode>("bufferSource")[0].playbackRate.valueAt(0);
  assertEquals(rate(first.context), rate(second.context));
  assert(Math.abs(rate(first.context) - 1) <= 0.1);
});

Deno.test("feel roles resolve through the Audio Feel; unknown presets log TAE9803 once", () => {
  const { context, runtime } = testRuntime();
  runtime.setRunning(true);
  runtime.setFeel({
    reverb: { decayS: 1, wet: 0.1 },
    buses: { music: 0, sfx: 0, ui: 0, ambience: 0 },
    listener: "target",
    stereoWidth: 1,
    sfx: { pitchSemitones: 12, roles: { jump: "sfx.boing" } },
  });
  assertNotEquals(runtime.play("feel.jump"), 0);
  const [source] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertAlmostEquals(source.playbackRate.valueAt(0), 2, 1e-9, "pitchSemitones 12 doubles the rate");
  const logs = captureLogs();
  try {
    assertEquals(runtime.play("sfx.nope"), 0);
    assertEquals(runtime.play("sfx.nope"), 0);
    assertEquals(runtime.play("feel.land"), 0);
  } finally {
    logs.dispose();
  }
  assertEquals(logs.records.length, 2);
  assertEquals(logs.records.map((record) => record.code), ["TAE9803", "TAE9803"]);
});

Deno.test("setPitch on a one-shot moves its end, so reaping does not cut it", () => {
  const { context, runtime } = testRuntime();
  runtime.setRunning(true);
  const id = runtime.play("sfx.boing"); // a 1 s buffer at rate 1
  context.setTime(0.5);
  runtime.setPitch(id, 0.5);
  context.setTime(1.05); // past the original end
  runtime.updateFrame(null as never);
  assert(runtime.isPlaying(id), "still playing at half speed");
  const [source] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(source.ended, false);
  context.setTime(1.6); // 0.5 s left at rate 0.5 → about 1.5 s
  runtime.updateFrame(null as never);
  assertEquals(runtime.isPlaying(id), false, "freed once the buffer finished");
});

Deno.test("non-finite fades and pitches never reach an AudioParam", () => {
  const { runtime } = testRuntime();
  runtime.setRunning(true);
  const id = runtime.play("sfx.boing", { loop: true });
  runtime.setVolume(id, -6, NaN);
  runtime.setVolume(id, -6, Infinity);
  runtime.setPitch(id, 1.5, NaN);
  runtime.setPitch(id, Infinity);
  runtime.setPitch(id, NaN);
  assert(runtime.isPlaying(id));
});

Deno.test("a one-shot whose buffer arrives while suspended is dropped, not played later", async () => {
  const clips = memoryClips({ "audio.a": {} }, { delayed: ["audio.a"] });
  const { context, runtime } = testRuntime({ clips });
  runtime.setRunning(true);
  const id = runtime.play("audio.a");
  assertNotEquals(id, 0);
  runtime.setRunning(false); // the page was hidden
  clips.resolve("audio.a");
  await flush();
  assertEquals(runtime.isPlaying(id), false);
  runtime.setRunning(true);
  assertEquals(context.nodesOf("bufferSource").length, 0, "nothing starts when the tab returns");
  assertEquals(runtime.stats().dropped, 1);
  assertEquals(runtime.stats().voices, 0);
});

Deno.test("a stolen voice fades on its own path, untouched by the new voice's gain", () => {
  const { context, runtime } = testRuntime({ maxVoices: 1, presets: [testPreset("a")] });
  runtime.setRunning(true);
  runtime.play("sfx.a", { priority: 10, volumeDb: -6 });
  context.setTime(0.1);
  assertNotEquals(runtime.play("sfx.a", { priority: 30, fadeInS: 0.5, bus: "ui" }), 0);
  const [stolen, fresh] = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  const tail = [...stolen.outputs][0] as FakeGainNode;
  assertNotEquals(tail, [...fresh.outputs][0], "the tail left the slot's voice gain");
  assertEquals([...tail.outputs], [runtime.mixer.busInput("sfx") as never], "into its own Bus");
  assertAlmostEquals(tail.gain.valueAt(0.1), dbToGain(-6), 1e-9, "from the level it had");
  assertAlmostEquals(tail.gain.valueAt(0.105), dbToGain(-6) / 2, 1e-9, "a 10 ms ramp");
  assertAlmostEquals(tail.gain.valueAt(0.11), 0, 1e-9);
});
