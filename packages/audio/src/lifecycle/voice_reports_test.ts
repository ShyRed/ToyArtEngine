/**
 * The two engine-glue reads of voices (M14 contract §14.3, §16.4): `onVoiceStart` reports every
 * voice start through the facade (automation's recent plays) and `runtime.voiceYaw` gives a
 * spatial voice's listener-relative yaw (Sound Cue Indicators).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { createFakeLifecycleEnvironment } from "../../testing.ts";
import { createAudioRuntime } from "../runtime/audio_runtime.ts";
import type { AudioRuntimeFactory, AudioVoiceStart } from "../runtime/runtime_handle.ts";
import { stubSources, testPreset } from "../runtime/runtime_test_support.ts";
import { createAudioPlugin } from "./audio_plugin.ts";

const RUNTIME: AudioRuntimeFactory = {
  createAudioRuntime: (context, options) =>
    createAudioRuntime(context, {
      ...options,
      createSources: stubSources([testPreset("boing")], { sfxSeconds: 5 }),
      createOfflineContext: null,
    }),
};

function runningGame() {
  const environment = createFakeLifecycleEnvironment();
  const simulation = createSimulation({ plugins: [createAudioPlugin({ environment })] });
  const audio = simulation.world.resource("audio");
  audio.attach(RUNTIME);
  environment.gesture();
  assertEquals(audio.state, "running");
  return { simulation, audio };
}

Deno.test("onVoiceStart reports key, bus, volume, pitch and Entity of every voice start", () => {
  const { simulation, audio } = runningGame();
  const records: AudioVoiceStart[] = [];
  const unsubscribe = audio.onVoiceStart((voice) => records.push({ ...voice }));
  const entity = simulation.world.spawn({ transform: { position: { x: 0, y: 0, z: -4 } } });
  const id = audio.play("sfx.boing", { volumeDb: -6, pitch: 1.5, entity });
  assert(id > 0);
  assertEquals(records.length, 1);
  assertEquals(records[0].id, id);
  assertEquals(records[0].key, "sfx.boing");
  assertEquals(records[0].bus, "sfx");
  assertAlmostEquals(records[0].volumeDb, -6, 1e-9);
  assertAlmostEquals(records[0].pitch, 1.5, 1e-9);
  assertEquals(records[0].entity, entity.id);
  unsubscribe();
  audio.play("sfx.boing");
  assertEquals(records.length, 1, "no reports after unsubscribing");
  simulation.dispose();
});

Deno.test("voiceYaw is the listener-relative yaw of a spatial voice, NaN otherwise", () => {
  const { simulation, audio } = runningGame();
  audio.setListenerPose({ position: { x: 0, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } });
  const right = audio.play("sfx.boing", { position: { x: 3, y: 0, z: 0 } });
  const behind = audio.play("sfx.boing", { position: { x: 0, y: 0, z: 5 } });
  const flat = audio.play("sfx.boing");
  simulation.step(1);
  const runtime = audio.runtime!;
  assertAlmostEquals(runtime.voiceYaw(right), Math.PI / 2, 1e-6);
  assertAlmostEquals(Math.abs(runtime.voiceYaw(behind)), Math.PI, 1e-6);
  assert(Number.isNaN(runtime.voiceYaw(flat)), "not spatial");
  assert(Number.isNaN(runtime.voiceYaw(12345)), "stale id");
  simulation.dispose();
});
