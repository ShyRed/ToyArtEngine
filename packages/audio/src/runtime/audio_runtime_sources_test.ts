/**
 * The runtime core and the real sound sources together (M14 contract §20.2): Plugin "audio" with
 * `@toyart/audio/runtime` attached on a fake context, SFX rendered on the main-thread fallback
 * (one variant per Frame from the delegating `audio.frame` System), Reverb Zones picked for the
 * Listener pose, impacts played through `playRef`, and `game.audio.sfx`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createSimulation, type Entity, type Simulation } from "@toyart/core";
import { renderSfx, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import * as runtimeModule from "../../runtime.ts";
import {
  createFakeLifecycleEnvironment,
  type FakeAudioBufferSourceNode,
  type FakeAudioContext,
} from "../../testing.ts";
import { createAudioPlugin } from "../lifecycle/audio_plugin.ts";

/** Steps `frames` Frames, letting promises settle after each one. */
async function stepFrames(simulation: Simulation, frames: number): Promise<void> {
  for (let i = 0; i < frames; i++) {
    simulation.step(1);
    await new Promise((done) => setTimeout(done, 0));
  }
}

/** A running Game with the real runtime and sound sources (main-thread SFX). */
function runningGame(): { simulation: Simulation; context: FakeAudioContext } {
  const environment = createFakeLifecycleEnvironment();
  const simulation = createSimulation({
    plugins: [createAudioPlugin({ environment, synthWorklet: false })],
  });
  const audio = simulation.world.resource("audio");
  audio.attach(runtimeModule);
  environment.gesture();
  assertEquals(audio.state, "running");
  return { simulation, context: environment.contexts[0] };
}

Deno.test("an SFX Preset renders on the fallback through the Systems and plays a voice", async () => {
  const { simulation, context } = runningGame();
  const audio = simulation.world.resource("audio");
  assertEquals(audio.synth.available, false, "synthWorklet: false is the fallback path");
  const id = audio.play("sfx.boing");
  assert(id > 0);
  await stepFrames(simulation, 6);
  const sources = context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");
  assertEquals(sources.length, 1, "the voice started once its variant rendered");
  assert(sources[0].buffer !== null);
  assertEquals(audio.stats().sfxVariants, 4, "all four variants rendered, one per Frame");
  simulation.dispose();
});

Deno.test("a Reverb Zone around the Listener becomes the active reverb", async () => {
  const { simulation } = runningGame();
  const audio = simulation.world.resource("audio");
  await stepFrames(simulation, 1);
  assertEquals(audio.stats().reverb, "feel");
  simulation.world.spawn({ transform: {}, reverbZone: { preset: "cave" } });
  audio.setListenerPose({ position: { x: 0, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } });
  await stepFrames(simulation, 1);
  assertEquals(audio.stats().reverb, "cave");
  audio.setListenerPose({ position: { x: 100, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } });
  await stepFrames(simulation, 1);
  assertEquals(audio.stats().reverb, "feel");
  simulation.dispose();
});

Deno.test("impacts handed to the audio Resource play their Surface's sound", async () => {
  const { simulation, context } = runningGame();
  const world = simulation.world;
  const audio = world.resource("audio");
  const floor = world.spawn({ transform: {} }) as Entity;
  const block = world.spawn({ transform: {}, impactSound: { surface: "wood" } }) as Entity;
  audio.handleImpacts(world, [{ a: floor, b: block, force: 40, direction: { x: 0, y: 1, z: 0 } }], {
    familyOf: () => null,
    isDynamic: (entity) => entity === block,
  });
  await stepFrames(simulation, 6);
  assertEquals(context.nodesOf("bufferSource").length, 1, "sfx.woodClack played");
  simulation.dispose();
});

Deno.test("game.audio.sfx defines, lists and renders presets like renderSfx", async () => {
  const { simulation } = runningGame();
  const audio = simulation.world.resource("audio");
  assert(audio.sfx.names().includes("boing"));
  audio.sfx.define({ ...SHIPPED_SFX_PRESETS.boing, name: "boingTweak" });
  assert(audio.sfx.names().includes("boingTweak"));
  const samples = await audio.sfx.render("boingTweak", { seed: 7, sampleRate: 48000 });
  const expected = renderSfx({ ...SHIPPED_SFX_PRESETS.boing, name: "boingTweak" }, {
    seed: 7,
    sampleRate: 48000,
  });
  assertEquals(samples.length, expected.length);
  assertEquals(samples[1000], expected[1000]);
  simulation.dispose();
});
