/**
 * The facade before the runtime, when unavailable, and the hand-over at attach (M14 contract §6.1,
 * §16.2, §19.2).
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals, assertRejects, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import { createFakeLifecycleEnvironment, type FakeAudioBufferSourceNode } from "../../testing.ts";
import { PENDING_SOUND_SLOT, SOUND_ID_SLOTS } from "../audio_constants.ts";
import type { CaptionCue } from "../audio_types.ts";
import { createAudioRuntime } from "../runtime/audio_runtime.ts";
import type { AudioRuntimeFactory } from "../runtime/runtime_handle.ts";
import { flush, memoryClips, stubSources, testPreset } from "../runtime/runtime_test_support.ts";
import { AudioFacade } from "./audio_facade.ts";
import { AudioLifecycle } from "./audio_lifecycle.ts";

/** The runtime module with stub sound sources. */
const RUNTIME: AudioRuntimeFactory = {
  createAudioRuntime: (context, options) =>
    createAudioRuntime(context, {
      ...options,
      createSources: stubSources([
        testPreset("boing"),
        testPreset("squeak", { caption: "c.squeak" }),
      ]),
      createOfflineContext: null,
    }),
};

/** A facade over a fake environment, lifecycle started. */
function setup() {
  const environment = createFakeLifecycleEnvironment();
  const lifecycle = new AudioLifecycle(environment);
  const clips = memoryClips({ "audio.song": { settings: { bus: "music" } } });
  const facade = new AudioFacade(lifecycle, {}, { unavailableReason: "", clips: () => clips });
  facade.startLifecycle();
  return { environment, facade };
}

Deno.test("unavailable: play returns 0, warns TAE9801 once, ready and preload resolve", async () => {
  const facade = new AudioFacade(new AudioLifecycle(null), {}, {
    unavailableReason: "headless Game",
    clips: () => null,
  });
  const logs = captureLogs();
  try {
    assertEquals(facade.play("sfx.boing"), 0);
    assertEquals(facade.play("sfx.boing", { loop: true }), 0);
  } finally {
    logs.dispose();
  }
  assertEquals(logs.records.map((record) => record.code), ["TAE9801"]);
  await facade.ready;
  await facade.preload(["sfx.boing"]);
  assertEquals(facade.state, "unavailable");
  assertEquals(facade.stats().state, "unavailable");
  assertEquals(facade.stats().voices, 0);
  facade.attach(RUNTIME);
  assertEquals(facade.runtime, null);
});

Deno.test("sfx.render rejects with TAE9801 when audio is unavailable from the start", async () => {
  const facade = new AudioFacade(new AudioLifecycle(null), {}, {
    unavailableReason: "headless Game",
    clips: () => null,
  });
  const error = await assertRejects(() => facade.sfx.render("boing"));
  assert(isToyArtError(error, "TAE9801"));
});

Deno.test("sfx.render waiting for the runtime rejects with TAE9801 after fail()", async () => {
  const { facade } = setup();
  const pending = facade.sfx.render("boing");
  facade.fail("the runtime module did not load");
  const error = await assertRejects(() => pending);
  assert(isToyArtError(error, "TAE9801"));
  const later = await assertRejects(() => facade.sfx.render("boing"));
  assert(isToyArtError(later, "TAE9801"));
});

Deno.test("before the runtime: one-shots return 0, loops get pending ids", () => {
  const { facade } = setup();
  assertEquals(facade.state, "locked");
  assertEquals(facade.play("sfx.boing"), 0);
  const loop = facade.play("sfx.boing", { loop: true });
  assertEquals(loop % SOUND_ID_SLOTS, PENDING_SOUND_SLOT);
  assert(facade.isPlaying(loop));
  facade.stop(loop);
  assertEquals(facade.isPlaying(loop), false);
  const error = assertThrows(() => facade.play("boing"));
  assertEquals(isToyArtError(error) && error.code, "TAE9802");
});

Deno.test("mixer settings before the runtime are kept and applied when it arrives", () => {
  const { environment, facade } = setup();
  const music = facade.mixer.bus("music");
  music.volumeDb = -3;
  facade.mixer.bus("ui").muted = true;
  facade.mixer.mono = true;
  facade.mixer.setSnapshot("pause");
  facade.applySettings({ volumes: { music: 0.5 } });
  assertEquals(music.effectiveDb, 20 * Math.log10(0.5) - 3 - 6);
  const error = assertThrows(() => facade.mixer.setSnapshot("nope"));
  assertEquals(isToyArtError(error) && error.code, "TAE9806");
  facade.attach(RUNTIME);
  assertEquals(facade.runtime, null, "no context before the gesture");
  environment.gesture();
  const runtime = facade.runtime!;
  assertNotEquals(runtime, null);
  assertEquals(runtime.mixer.bus("music").volumeDb, -3);
  assertEquals(runtime.mixer.bus("ui").muted, true);
  assertEquals(runtime.mixer.mono, true);
  assertEquals(runtime.mixer.snapshot, "pause");
  assertEquals(music.effectiveDb, runtime.mixer.bus("music").effectiveDb);
  music.volumeDb = 0;
  assertEquals(runtime.mixer.bus("music").volumeDb, 0, "same object delegates afterwards");
});

Deno.test("attach after the gesture creates the runtime; pending loops and music start", async () => {
  const { environment, facade } = setup();
  const loop = facade.play("sfx.boing", { loop: true });
  facade.music.play("audio.song", { fadeS: 0 });
  environment.gesture();
  assertEquals(facade.state, "starting");
  let ready = false;
  facade.ready.then(() => ready = true);
  facade.attach(RUNTIME);
  await flush();
  assert(ready);
  assertEquals(facade.state, "running");
  const context = environment.contexts[0];
  const sources = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(sources.length, 2, "the loop and the music track");
  assert(facade.isPlaying(loop));
  assertEquals(facade.music.track, "audio.song");
  facade.stop(loop, 0);
  assertEquals(facade.isPlaying(loop), false);
  assertEquals(facade.stats().state, "running");
});

Deno.test("hidden suspends playback; captions reach onCaption listeners", () => {
  const { environment, facade } = setup();
  facade.attach(RUNTIME);
  environment.gesture();
  const cues: CaptionCue[] = [];
  facade.onCaption((cue) => cues.push(cue));
  assertNotEquals(facade.play("sfx.squeak"), 0);
  assertEquals(cues.map((cue) => cue.text), ["c.squeak"]);
  environment.setVisibility("hidden");
  assertEquals(facade.state, "suspended");
  assertEquals(facade.runtime!.running, false);
  assertEquals(facade.play("sfx.boing"), 0, "no one-shots while hidden");
  environment.setVisibility("visible");
  assertEquals(facade.runtime!.running, true);
});

Deno.test("dispose closes the context; a late attach builds nothing on it", async () => {
  const { environment, facade } = setup();
  facade.play("sfx.boing", { loop: true });
  facade.preload(["sfx.squeak"]);
  environment.gesture();
  const context = environment.contexts[0];
  facade.dispose();
  assertEquals(context.state, "closed", "the context is closed");
  facade.attach(RUNTIME);
  await flush();
  assertEquals(facade.runtime, null, "no runtime after dispose");
  assertEquals(context.nodesOf("bufferSource").length, 0, "the queued loop never starts");
  assertEquals(context.nodesOf("gain").length, 0, "no mixer on the closed context");
});

Deno.test("dispose after the runtime exists disposes it, then closes the context", async () => {
  const { environment, facade } = setup();
  facade.attach(RUNTIME);
  environment.gesture();
  await flush();
  const context = environment.contexts[0];
  assert(facade.runtime !== null);
  facade.dispose();
  assertEquals(facade.runtime, null);
  assertEquals(context.state, "closed");
  facade.dispose();
  assertEquals(context.state, "closed", "a second dispose is a no-op");
});
