/**
 * `game.audio.music` of the facade (M15 contract §9.3): what it keeps before the runtime (the
 * latest request, intensity, overrides, definitions, clock listeners), the hand-over at attach,
 * and the no-op behaviour when audio is unavailable.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import {
  createFakeLifecycleEnvironment,
  createFakeTimers,
  type FakeTimers,
} from "../../testing.ts";
import { createAudioRuntime } from "../runtime/audio_runtime.ts";
import type { AudioRuntimeFactory } from "../runtime/runtime_handle.ts";
import { memoryClips, stubSources } from "../runtime/runtime_test_support.ts";
import { fakeProcgenMusic, notesScore, recordingRenderer } from "../music/music_test_support.ts";
import { AudioFacade } from "./audio_facade.ts";
import { AudioLifecycle } from "./audio_lifecycle.ts";

/** A facade over a fake environment whose runtime uses fake music seams. */
function setup() {
  const environment = createFakeLifecycleEnvironment();
  const lifecycle = new AudioLifecycle(environment);
  const clips = memoryClips({ "audio.song": { settings: { bus: "music" } } });
  const facade = new AudioFacade(lifecycle, { musicScores: [notesScore("theme")] }, {
    unavailableReason: "",
    clips: () => clips,
  });
  facade.startLifecycle();
  const state: { timers: FakeTimers | null } = { timers: null };
  const runtimeModule: AudioRuntimeFactory = {
    createAudioRuntime: (context, options) => {
      const fake = environment.contexts[0];
      state.timers = createFakeTimers(fake);
      return createAudioRuntime(context, {
        ...options,
        createSources: stubSources([]),
        createOfflineContext: null,
        music: {
          loadProcgenMusic: () => Promise.resolve(fakeProcgenMusic()),
          noteRenderer: recordingRenderer(fake, 0.5),
          timers: state.timers,
          performanceNow: () => fake.performanceNow(),
        },
      });
    },
  };
  return { environment, facade, runtimeModule, state };
}

/** Lets the request chain settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

Deno.test("before the runtime: intensity, overrides, the request and listeners are handed over", async () => {
  const { environment, facade, runtimeModule, state } = setup();
  const music = facade.music;
  music.intensity = 2;
  assertEquals(music.intensity, 1, "clamped");
  music.intensity = 0.5;
  music.setLayer("sparkle", true);
  music.playScore("theme", { fadeS: 0 });
  const beats: number[] = [];
  music.clock.onBeat((event) => beats.push(event.beat));
  assertEquals(music.clock.running, false);
  assertEquals(music.score, null);
  assertEquals(facade.stats().music.intensity, 0.5);
  environment.gesture();
  facade.attach(runtimeModule);
  await settle();
  assertEquals(music.score, "theme");
  assertEquals(music.intensity, 0.5);
  assertEquals(music.layers().find((layer) => layer.name === "sparkle")?.override, true);
  state.timers!.runUntilAudioTime(1.2);
  assert(music.clock.running);
  assertEquals(beats, [0, 1, 2], "beats at 0.1, 0.6 and 1.1");
});

Deno.test("before the runtime: a later request replaces the kept one; stop forgets it", async () => {
  const { environment, facade, runtimeModule } = setup();
  facade.music.play("audio.song");
  assertEquals(facade.music.track, "audio.song");
  facade.music.playScore("theme");
  assertEquals(facade.music.track, null);
  facade.music.stop();
  environment.gesture();
  facade.attach(runtimeModule);
  await settle();
  assertEquals(facade.music.score, null);
  assertEquals(facade.music.playing, false);
});

Deno.test("an unsubscribed listener is not handed over; playMidi checks Asset IDs early", async () => {
  const { environment, facade, runtimeModule, state } = setup();
  const beats: number[] = [];
  const off = facade.music.clock.onBeat((event) => beats.push(event.beat));
  off();
  const error = assertThrows(() => facade.music.playMidi("audio.song"));
  assert(isToyArtError(error) && error.code === "TAE9813");
  facade.music.playScore("theme", { fadeS: 0 });
  environment.gesture();
  facade.attach(runtimeModule);
  await settle();
  state.timers!.runUntilAudioTime(1.2);
  assertEquals(beats, []);
});

Deno.test("unavailable: music calls are no-ops, prepare resolves, the clock stays stopped", async () => {
  const facade = new AudioFacade(new AudioLifecycle(null), {}, {
    unavailableReason: "headless Game",
    clips: () => null,
  });
  facade.music.playStyle("cozy-village");
  facade.music.playScore(notesScore());
  facade.music.intensity = 0.3;
  await facade.music.prepare("theme");
  await facade.music.prepare({ style: "cozy-village" });
  const off = facade.music.clock.onBeat(() => {});
  off();
  assertEquals(facade.music.clock.running, false);
  assertEquals(facade.music.clock.bpm, 0);
  assert(Number.isNaN(facade.music.clock.beat));
  assertEquals(facade.music.playing, false);
  assertEquals(facade.music.layers(), []);
  assertEquals(facade.stats().music.source, "none");
});
