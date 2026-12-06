/**
 * Plugin "audio" in a Simulation (M14 contract §3, §7.1, §16.1): Components and Resource in every
 * Game, unavailable headless, delegating Systems that no-op until the runtime, and `audioSource`
 * voices that start, ramp, restart and stop.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { captureLogs, createSimulation } from "@toyart/core";
import { createFakeLifecycleEnvironment, type FakeAudioBufferSourceNode } from "../../testing.ts";
import { createAudioRuntime } from "../runtime/audio_runtime.ts";
import type { AudioRuntimeFactory } from "../runtime/runtime_handle.ts";
import { stubSources, testPreset } from "../runtime/runtime_test_support.ts";
import { createAudioPlugin } from "./audio_plugin.ts";

const RUNTIME: AudioRuntimeFactory = {
  createAudioRuntime: (context, options) =>
    createAudioRuntime(context, {
      ...options,
      createSources: stubSources([testPreset("boing"), testPreset("pop")], { sfxSeconds: 5 }),
      createOfflineContext: null,
    }),
};

Deno.test("headless Games register the Components and an unavailable facade", () => {
  const simulation = createSimulation({ plugins: [createAudioPlugin({}, { headless: true })] });
  const world = simulation.world;
  const entity = world.spawn({
    audioSource: { sound: "sfx.boing" },
    impactSound: {},
    reverbZone: {},
  });
  assertEquals(entity.audioSource.loop, true);
  assertEquals(entity.audioSource.refDistance, 2);
  const audio = world.resource("audio");
  assertEquals(audio.state, "unavailable");
  assertEquals(audio.play("sfx.boing"), 0);
  simulation.step(3);
  simulation.dispose();
});

Deno.test("the musicTime Resource, the music events and audio.musicTime exist headless", () => {
  const simulation = createSimulation({ plugins: [createAudioPlugin({}, { headless: true })] });
  const world = simulation.world;
  const system = world.registry.systems().find((entry) => entry.name === "audio.musicTime");
  assertEquals(system?.phase, "input");
  assertEquals(world.registry.events().map((event) => event.name).sort(), [
    "musicBeat",
    "musicSection",
  ]);
  world.resource("audio").music.intensity = 0.4;
  simulation.step(2);
  const time = world.resource("musicTime");
  assertEquals(time.playing, false);
  assertEquals(time.intensity, 0.4);
  simulation.dispose();
});

Deno.test("audio: false is unavailable; invalid options warn TAE9809", () => {
  const off = createSimulation({ plugins: [createAudioPlugin(false)] });
  assertEquals(off.world.resource("audio").available, false);
  off.dispose();
  const logs = captureLogs();
  try {
    const simulation = createSimulation({
      plugins: [
        createAudioPlugin({ maxVoices: 500, environment: createFakeLifecycleEnvironment() }),
      ],
    });
    assertEquals(simulation.world.resource("audio").stats().maxVoices, 32);
    simulation.dispose();
  } finally {
    logs.dispose();
  }
  assertEquals(logs.records.map((record) => record.code), ["TAE9809"]);
});

Deno.test("audioSource voices start once audio runs and stop when the Entity goes", () => {
  const environment = createFakeLifecycleEnvironment();
  const simulation = createSimulation({ plugins: [createAudioPlugin({ environment })] });
  const world = simulation.world;
  const entity = world.spawn({
    transform: { position: { x: 0, y: 0, z: -3 } },
    audioSource: { sound: "sfx.boing", volumeDb: -6 },
  });
  simulation.step(1);
  const audio = world.resource("audio");
  audio.attach(RUNTIME);
  simulation.step(1);
  assertEquals(audio.state, "locked");
  environment.gesture();
  assertEquals(audio.state, "running");
  const context = environment.contexts[0];
  simulation.step(1);
  let sources = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(sources.length, 1);
  assertEquals(sources[0].loop, true);
  simulation.step(1);
  assertEquals(context.nodesOf("bufferSource").length, 1, "started once");
  // Changing the sound restarts.
  world.add(entity, "audioSource", { sound: "sfx.pop" });
  simulation.step(1);
  sources = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(sources.length, 2);
  assertNotEquals(sources[0].stoppedAt, null);
  // Removing the Entity stops the voice with a fade.
  world.despawn(entity);
  simulation.step(1);
  assert(sources[1].stoppedAt !== null && sources[1].stoppedAt > context.currentTime);
  simulation.dispose();
});

Deno.test("an invalid audioSource sound logs TAE9802 once and is skipped", () => {
  const environment = createFakeLifecycleEnvironment();
  const simulation = createSimulation({ plugins: [createAudioPlugin({ environment })] });
  const world = simulation.world;
  world.resource("audio").attach(RUNTIME);
  environment.gesture();
  world.spawn({ audioSource: { sound: "boing" } });
  const logs = captureLogs();
  try {
    simulation.step(3);
  } finally {
    logs.dispose();
  }
  assertEquals(logs.records.map((record) => record.code), ["TAE9802"]);
  assertEquals(environment.contexts[0].nodesOf("bufferSource").length, 0);
  simulation.dispose();
});

Deno.test("an audioSource loop the pool stole is requested again once a slot frees", () => {
  const environment = createFakeLifecycleEnvironment();
  const simulation = createSimulation({
    plugins: [createAudioPlugin({ environment, maxVoices: 1 })],
  });
  const world = simulation.world;
  const audio = world.resource("audio");
  audio.attach(RUNTIME);
  environment.gesture();
  world.spawn({ audioSource: { sound: "sfx.boing" } });
  simulation.step(1);
  const context = environment.contexts[0];
  assertEquals(context.nodesOf("bufferSource").length, 1, "the loop plays");
  assertNotEquals(audio.play("sfx.pop", { priority: 200 }), 0);
  assertEquals(audio.stats().stolen, 1, "the one-shot stole the loop's slot");
  simulation.step(2);
  assertEquals(context.nodesOf("bufferSource").length, 2, "no slot while the one-shot plays");
  context.setTime(context.currentTime + 6); // the 5 s one-shot ended
  simulation.step(2);
  const sources = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(sources.length, 3, "the loop restarted");
  assertEquals(sources[2].loop, true);
  assertEquals(audio.stats().voices, 1);
  simulation.dispose();
});
