/**
 * `__toyart.audio` (M14 contract §16.4): the recent plays ring (64, oldest first, copies), JSON
 * play options with Entity ids, `renderPreset` matching the Deno render of the same seed, and
 * `defineSfx`.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import type { AudioVoiceStart } from "@toyart/audio";
import { hashSamples, renderSfx, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import type { AutomationHost } from "../automation.ts";
import type { GameBase } from "../game.ts";
import type {} from "../open_world/streamed_chunk.ts"; // ComponentTypes of the engine graph
import { loadAudioLazy } from "./audio_lazy_types.ts";
import { createAudioAutomation } from "./automation_audio.ts";
import { RECENT_PLAYS, RecentPlays } from "./recent_plays.ts";
import { runningAudio, stepFrames } from "./audio_test_kit.ts";

function voice(index: number): AudioVoiceStart {
  return {
    id: index + 1,
    key: `sfx.p${index}`,
    bus: "sfx",
    volumeDb: -index,
    pitch: 1,
    entity: null,
    timeS: index,
  };
}

Deno.test("recent plays keep the last 64 voice starts, oldest first, as copies", () => {
  const recent = new RecentPlays();
  assertEquals(recent.list(), []);
  for (let i = 0; i < RECENT_PLAYS + 6; i++) recent.push(voice(i));
  const list = recent.list();
  assertEquals(list.length, RECENT_PLAYS);
  assertEquals(list[0].key, "sfx.p6");
  assertEquals(list.at(-1)?.key, `sfx.p${RECENT_PLAYS + 5}`);
  assertEquals(list[0], {
    key: "sfx.p6",
    bus: "sfx",
    volumeDb: -6,
    pitch: 1,
    entity: null,
    time: 6,
  });
  recent.push(voice(100));
  assertEquals(list[0].key, "sfx.p6", "returned records are copies");
});

/**
 * `__toyart.audio` over a running audio Simulation. The lazy audio entry is loaded first, as
 * `startRuntime` does before it attaches the runtime (the recent plays ring comes from it).
 */
async function automation() {
  await loadAudioLazy();
  const running = runningAudio();
  const host = {
    game: { world: running.simulation.world } as unknown as GameBase,
    assertUsable() {},
  } as unknown as AutomationHost;
  const guard = <T>(_method: string, fn: () => T): T => fn();
  return { ...running, api: createAudioAutomation(host, guard).audio };
}

Deno.test("play takes Entity ids and recentPlays records the voice", async () => {
  const { simulation, api } = await automation();
  const entity = simulation.world.spawn({ transform: { position: { x: 0, y: 0, z: -3 } } });
  assertEquals(api.state(), "running");
  const id = api.play("sfx.boing", { entity: entity.id as number, volumeDb: -3 });
  assert(id > 0);
  await stepFrames(simulation, 6);
  const plays = api.recentPlays();
  assertEquals(plays.length, 1);
  assertEquals(plays[0].key, "sfx.boing");
  assertEquals(plays[0].entity, entity.id as number);
  assertEquals(api.stats().state, "running");
  const error = assertThrows(() => api.play("sfx.boing", { entity: 9999 }));
  assert(isToyArtError(error, "TAE9005"));
  simulation.dispose();
});

Deno.test("renderPreset matches the Deno render of the same seed at 48 kHz", async () => {
  const { simulation, api } = await automation();
  const result = await api.renderPreset("plink", 7);
  const expected = renderSfx(SHIPPED_SFX_PRESETS.plink, { seed: 7, sampleRate: 48000 });
  assertEquals(result.hash, hashSamples(expected));
  assertEquals(result.length, expected.length);
  assert(result.peak > 0 && result.peak <= 1);
  assertEquals(result.path, "main", "Deno has no AudioWorklet: the main-thread path rendered it");
  simulation.dispose();
});

Deno.test("defineSfx defines a Game preset; invalid presets are rejected", async () => {
  const { simulation, api, audio } = await automation();
  api.defineSfx({ ...SHIPPED_SFX_PRESETS.boing, name: "boingTwo" });
  assert(audio.sfx.names().includes("boingTwo"));
  assertThrows(() => api.defineSfx({ name: "broken" }));
  await assertRejects(() => api.renderPreset("unknownPreset", 1));
  simulation.dispose();
});
