/**
 * The `sfx-renders` Work Queue (QA-24, M24 contract §3.4): every SFX Variant render counts until it
 * settles (main-thread fallback renders wait for their Frame's pump), and the `audio` Resource
 * registers the runtime's queue when the runtime loads and unregisters it on dispose.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createCountedQueue, createSimulation } from "@toyart/core";
import { SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import { createFakeLifecycleEnvironment } from "../../testing.ts";
import { createAudioRuntime } from "../runtime/audio_runtime.ts";
import type { AudioRuntimeFactory } from "../runtime/runtime_handle.ts";
import { stubSources, testPreset } from "../runtime/runtime_test_support.ts";
import { createFakeCore } from "../sources/fake_audio_test_support.ts";
import { SfxRenderer } from "../synth/offline_render.ts";
import { createAudioPlugin } from "./audio_plugin.ts";

Deno.test("an SFX render is pending in its queue until the fallback pump renders it", async () => {
  const core = createFakeCore();
  const work = createCountedQueue("sfx-renders");
  const renderer = new SfxRenderer({
    context: core.context,
    log: core.log,
    useWorklet: false,
    work,
  });
  const rendering = renderer.render(SHIPPED_SFX_PRESETS.boing, 1, undefined, 8000);
  assertEquals([work.pending(), work.completed()], [1, 0]);
  renderer.pump();
  await rendering;
  assertEquals([work.pending(), work.completed()], [0, 1]);
  await renderer.render(SHIPPED_SFX_PRESETS.boing, 1, undefined, -5).catch(() => {});
  assertEquals([work.pending(), work.completed()], [0, 2], "a rejected render settles too");
});

Deno.test("the audio Resource registers sfx-renders when the runtime loads", () => {
  const environment = createFakeLifecycleEnvironment();
  const simulation = createSimulation({ plugins: [createAudioPlugin({ environment })] });
  const work = simulation.world.resource("workQueues");
  const runtime: AudioRuntimeFactory = {
    createAudioRuntime: (context, options) =>
      createAudioRuntime(context, {
        ...options,
        createSources: stubSources([testPreset("boing")], { sfxSeconds: 1 }),
        createOfflineContext: null,
      }),
  };
  const names = () => work.list().map((queue) => queue.name);
  assertEquals(names().includes("sfx-renders"), false, "no runtime yet");
  simulation.world.resource("audio").attach(runtime);
  environment.gesture();
  assertEquals(names().includes("sfx-renders"), true);
  simulation.dispose();
  assertEquals(names().includes("sfx-renders"), false);
});
