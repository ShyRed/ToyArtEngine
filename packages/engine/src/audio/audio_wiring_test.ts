/**
 * Audio in created Games (M14 contract §16): `game.audio` on headless and browser Games, the
 * audio Plugin's place, the `audio` loader everywhere, settings v2 reaching the mixer, and the
 * browser glue handing the runtime the Audio Feel, the Quality and the Listener pose.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError, type Vec3 } from "@toyart/core";
import { type AudioResource, createAudioLoader, createMidiLoader } from "@toyart/audio";
import * as runtimeModule from "@toyart/audio/runtime";
import { createFakeLifecycleEnvironment } from "@toyart/audio/testing";
import { createGame } from "../create_game.ts";
import { resolveGameAudioOptions } from "../resolve_options.ts";
import { loadAudioLazy } from "./audio_lazy_types.ts";
import { AudioGlue } from "./audio_wiring.ts";
import { defineScreen } from "@toyart/ui";
import { defineProject } from "../project.ts";
import type { MusicScore, MusicStyle, SfxPreset, ToyInstrument } from "@toyart/procgen";

function preset(name: string): SfxPreset {
  return {
    name,
    doc: "Test.",
    layers: [{ wave: "sine", envelope: { attackMs: 1, sustainMs: 0, decayMs: 20 } }],
    jitter: { pitch: 0, volumeDb: 0 },
  };
}

Deno.test("a headless Game has game.audio: unavailable, play returns 0", async () => {
  const game = createGame({ headless: true });
  try {
    assertEquals(game.audio.state, "unavailable");
    assertEquals(game.audio.play("sfx.boing"), 0);
    const automation = await game.loadAutomation();
    assertEquals(automation.audio.state(), "unavailable");
    assertEquals(automation.audio.play("sfx.boing"), 0);
    assertEquals(automation.audio.recentPlays(), []);
    game.step(2);
  } finally {
    game.stop();
  }
});

Deno.test("every Game registers the audio and midi loaders (Levels with their Assets load headless)", () => {
  const game = createGame({ headless: true });
  try {
    const error = assertThrows(() => game.assets.registerLoader(createAudioLoader()));
    assert(isToyArtError(error, "TAE7006"), "an audio loader is already registered");
    const midi = assertThrows(() => game.assets.registerLoader(createMidiLoader()));
    assert(isToyArtError(midi, "TAE7006"), "a midi loader is already registered");
  } finally {
    game.stop();
  }
});

Deno.test("audio: false and headless Games ignore the environment", () => {
  const environment = createFakeLifecycleEnvironment();
  const off = createGame({ container: "#game", audio: false });
  const headless = createGame({ headless: true, audio: { environment } });
  try {
    assertEquals(off.audio.state, "unavailable");
    assertEquals(headless.audio.state, "unavailable");
    environment.gesture();
    assertEquals(environment.contexts.length, 0, "no AudioContext headless");
  } finally {
    off.stop();
    headless.stop();
  }
});

Deno.test("project sfxPresets come before createGame's", () => {
  const project = defineProject({
    name: "sounds",
    projectUrl: import.meta.url,
    sfxPresets: [preset("chirp")],
  });
  const resolved = resolveGameAudioOptions({
    project,
    audio: { maxVoices: 8, sfxPresets: [preset("honk")] },
  });
  assert(resolved !== false);
  assertEquals(resolved.sfxPresets?.map((p) => p.name), ["chirp", "honk"]);
  assertEquals(resolved.maxVoices, 8);
  assertEquals(resolveGameAudioOptions({ project, audio: false }), false);
  assertEquals(resolveGameAudioOptions({}), {});
});

Deno.test("project music styles, instruments and scores come before createGame's", () => {
  const style = (name: string) => ({ name }) as unknown as MusicStyle;
  const project = defineProject({
    name: "songs",
    projectUrl: import.meta.url,
    musicStyles: [style("hum")],
    musicInstruments: [{ name: "bell" } as unknown as ToyInstrument],
    musicScores: [{ name: "theme" } as unknown as MusicScore],
  });
  const resolved = resolveGameAudioOptions({
    project,
    audio: { musicStyles: [style("whistle")] },
  });
  assert(resolved !== false);
  assertEquals(resolved.musicStyles?.map((s) => s.name), ["hum", "whistle"]);
  assertEquals(resolved.musicInstruments?.map((i) => i.name), ["bell"]);
  assertEquals(resolved.musicScores?.map((s) => s.name), ["theme"]);
  assertEquals(resolved.sfxPresets, undefined);
});

/**
 * A browser Game (never started) whose audio runs on the fake environment. The lazy audio entry
 * is loaded first, as `startRuntime` does before it attaches the runtime (the Listener glue comes
 * from it).
 */
async function browserGame(quality: "low" | "high" = "high") {
  await loadAudioLazy();
  const environment = createFakeLifecycleEnvironment();
  const game = createGame({
    container: "#game",
    quality,
    settings: { storage: "memory" },
    audio: { environment, synthWorklet: false },
  });
  const audio = game.world.resource("audio") as AudioResource;
  audio.attach(runtimeModule);
  environment.gesture();
  assertEquals(audio.state, "running");
  return { game, audio };
}

function assertVec(actual: Readonly<Vec3>, expected: Vec3): void {
  assertAlmostEquals(actual.x, expected.x, 1e-9);
  assertAlmostEquals(actual.y, expected.y, 1e-9);
  assertAlmostEquals(actual.z, expected.z, 1e-9);
}

Deno.test("the browser glue forwards Quality, Audio Feel and the Listener pose each Frame", async () => {
  const { game, audio } = await browserGame("low");
  try {
    const player = game.world.spawn({ transform: { position: { x: 5, y: 1, z: -3 } } });
    game.world.spawn({ transform: {}, camera: { rig: "follow", follow: player.id } });
    game.step(1);
    assertEquals(audio.stats().maxVoices, 16, "Quality low caps the voices");
    const runtime = audio.runtime as unknown as {
      listener: { position: Vec3; forward: Vec3 };
      feel: { listener: string; stereoWidth: number };
    };
    assertVec(runtime.listener.position, { x: 5, y: 1, z: -3 });
    assertVec(runtime.listener.forward, { x: 0, y: 0, z: -1 });
    assertEquals(runtime.feel.listener, "target", "Diorama's Audio Feel");
    assertEquals(runtime.feel.stereoWidth, 1);
    game.style.set("storybook");
    game.step(1);
    assertEquals(runtime.feel.listener, "cameraPlane");
    assertEquals(runtime.feel.stereoWidth, 0.5);
  } finally {
    game.stop();
  }
});

Deno.test("settings v2 audio reaches the mixer: Bus volumes and mono", async () => {
  const { game, audio } = await browserGame();
  try {
    assertAlmostEquals(audio.mixer.bus("music").effectiveDb, 20 * Math.log10(0.8), 1e-6);
    game.settings.update({ audio: { volumes: { music: 0.5 }, mono: true } });
    assertAlmostEquals(audio.mixer.bus("music").effectiveDb, 20 * Math.log10(0.5), 1e-6);
    assertEquals(audio.mixer.mono, true);
  } finally {
    game.stop();
  }
});

Deno.test("TAE9028 warns once per impactSound Entity whose collider has no impact events", async () => {
  const { game } = await browserGame();
  const logs = captureLogs();
  try {
    game.world.spawn({ transform: {}, impactSound: {}, collider: { impactThreshold: 0 } });
    game.world.spawn({ transform: {}, impactSound: {}, collider: { impactThreshold: 1 } });
    game.step(3);
  } finally {
    logs.dispose();
    game.stop();
  }
  assertEquals(logs.records.filter((record) => record.code === "TAE9028").length, 1);
});

Deno.test("a rejected runtime import makes audio unavailable: ready and preload settle", async () => {
  const environment = createFakeLifecycleEnvironment();
  const game = createGame({
    container: "#game",
    settings: { storage: "memory" },
    audio: { environment, synthWorklet: false },
  });
  const logs = captureLogs();
  try {
    const audio = game.world.resource("audio") as AudioResource;
    const loop = audio.play("sfx.boing", { loop: true });
    assert(audio.isPlaying(loop), "the loop is pending");
    const preload = audio.preload(["sfx.boing"]);
    environment.gesture();
    assertEquals(audio.state, "starting");
    new AudioGlue("browser").startRuntime(
      game.world,
      () => Promise.reject(new Error("chunk gone")),
    );
    await audio.ready;
    await preload;
    assertEquals(audio.state, "unavailable");
    assertEquals(audio.available, false);
    assertEquals(audio.isPlaying(loop), false, "pending loops are dropped");
    assertEquals(audio.play("sfx.boing"), 0);
    assertEquals(audio.play("sfx.boing"), 0);
    const unavailable = logs.records.filter((record) => record.code === "TAE9801");
    assertEquals(unavailable.length, 1, "TAE9801 once");
    assert(unavailable[0].message.includes("chunk gone"), unavailable[0].message);
    environment.gesture();
    assertEquals(audio.state, "unavailable", "gestures no longer unlock");
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("M22: a pushed Screen plays feel.uiOpen (sfx.pop) on the ui Bus once audio runs", async () => {
  const { game, audio } = await browserGame();
  try {
    const plays: string[] = [];
    audio.onVoiceStart((voice) => plays.push(`${voice.key}@${voice.bus}`));
    game.ui.screens.push(
      defineScreen({ name: "soundCheck", doc: "Pushed for its sound.", mount() {} }),
    );
    for (let i = 0; i < 20 && plays.length === 0; i++) {
      game.step(1);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assertEquals(plays, ["sfx.pop@ui"]);
  } finally {
    game.stop();
  }
});
