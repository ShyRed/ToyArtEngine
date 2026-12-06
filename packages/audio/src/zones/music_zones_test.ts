/**
 * Music Zones (M15 contract §10, §14.2): what each kind plays, priority then the lowest Entity id,
 * hysteresis on exit, "last change wins", resuming the Game's music on leaving every zone, and
 * the wiring through `SoundSources.updateZones`.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import { captureLogs, getLogger, type Vec3 } from "@toyart/core";
import type { MusicZoneTarget } from "../runtime/runtime_types.ts";
import { createAudioTestSimulation, spawnRaw } from "../sources/audio_components_test_support.ts";
import { createFakeCore } from "../sources/fake_audio_test_support.ts";
import { createSoundSourcesWith } from "../sources/sound_sources.ts";
import { createZoneTarget } from "../music/music_views.ts";
import { MusicZones } from "./music_zones.ts";

/** A target that records its calls. */
class FakeMusicTarget implements MusicZoneTarget {
  readonly calls: string[] = [];
  #intensity = 0;
  failNext = false;
  get intensity(): number {
    return this.#intensity;
  }
  set intensity(value: number) {
    this.#intensity = value;
    this.calls.push(`intensity ${value}`);
  }
  playStyle(style?: string, options?: object): void {
    this.#record(`style ${style ?? "<feel>"} ${JSON.stringify(options ?? {})}`);
  }
  playMidi(midi: string): void {
    this.#record(`midi ${midi}`);
  }
  play(track: string): void {
    this.#record(`track ${track}`);
  }
  playScore(score: string): void {
    this.#record(`score ${score}`);
  }
  stop(): void {
    this.#record("stop");
  }
  resumeGameMusic(): void {
    this.#record("resume");
  }
  #record(call: string): void {
    if (this.failNext) {
      this.failNext = false;
      throw new Error(`refused: ${call}`);
    }
    this.calls.push(call);
  }
}

function setup() {
  const sim = createAudioTestSimulation();
  const target = new FakeMusicTarget();
  const zones = new MusicZones(target, getLogger("music-zones-test"));
  const at = (x: number, y = 0, z = 0): Vec3 => ({ x, y, z });
  const update = (x: number) => zones.update(sim.world, at(x));
  return { sim, world: sim.world, target, zones, update };
}

Deno.test("no musicZone: nothing is called", () => {
  const { target, update, zones } = setup();
  for (let i = 0; i < 3; i++) update(0);
  assertEquals(target.calls, []);
  assertEquals(zones.current, null);
});

Deno.test("each kind plays its music, then the intensity applies; leaving resumes", () => {
  const { world, target, update } = setup();
  spawnRaw(world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    musicZone: { kind: "style", music: "cozy-village", area: "meadow", intensity: 0.2 },
  });
  spawnRaw(world, {
    transform: { position: { x: 100, y: 0, z: 0 } },
    musicZone: { kind: "style" },
  });
  spawnRaw(world, {
    transform: { position: { x: 200, y: 0, z: 0 } },
    musicZone: { kind: "midi", music: "midi.shop-tune", intensity: 0 },
  });
  spawnRaw(world, {
    transform: { position: { x: 300, y: 0, z: 0 } },
    musicZone: { kind: "track", music: "audio.garden-music" },
  });
  spawnRaw(world, {
    transform: { position: { x: 400, y: 0, z: 0 } },
    musicZone: { kind: "score", music: "toy-band" },
  });
  spawnRaw(world, {
    transform: { position: { x: 500, y: 0, z: 0 } },
    musicZone: { kind: "silence", shape: "sphere", size: { x: 10, y: 0, z: 0 } },
  });
  for (const x of [0, 0, 100, 200, 300, 400, 500, 50]) update(x);
  assertEquals(target.calls, [
    'style cozy-village {"area":"meadow","worldSeed":0}',
    "intensity 0.2",
    'style <feel> {"worldSeed":0}',
    "midi midi.shop-tune",
    "intensity 0",
    "track audio.garden-music",
    "score toy-band",
    "stop",
    "resume",
  ]);
});

Deno.test("priority wins, then the lowest Entity id", () => {
  const { world, target, zones, update } = setup();
  const big = spawnRaw(world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    musicZone: { music: "big", size: { x: 100, y: 10, z: 100 } },
  });
  const twin = spawnRaw(world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    musicZone: { music: "twin", size: { x: 100, y: 10, z: 100 } },
  });
  const shop = spawnRaw(world, {
    transform: { position: { x: 10, y: 0, z: 0 } },
    musicZone: { kind: "midi", music: "midi.shop", priority: 1, size: { x: 4, y: 4, z: 4 } },
  });
  update(0);
  assertStrictEquals(zones.current, big.id < twin.id ? big : twin);
  update(10);
  assertStrictEquals(zones.current, shop);
  update(0);
  assertEquals(target.calls.map((call) => call.split(" ").slice(0, 2).join(" ")), [
    "style big",
    "midi midi.shop",
    "style big",
  ]);
});

Deno.test("hysteresis: the current zone holds until 0.5 m outside", () => {
  const { world, target, zones, update } = setup();
  spawnRaw(world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    musicZone: { music: "meadow", size: { x: 10, y: 10, z: 10 } },
  });
  update(5.2); // outside (border at 5): not entered
  assertEquals(zones.current, null);
  update(4.9);
  update(5.4); // 0.4 m outside: still current
  assertEquals(target.calls.length, 1);
  update(5.6); // 0.6 m outside: left
  update(5.2); // re-entering needs to be inside again
  assertEquals(target.calls, ['style meadow {"worldSeed":0}', "resume"]);
});

Deno.test("last change wins: the zone does not re-act while it stays current", () => {
  const { world, target, update } = setup();
  spawnRaw(world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    musicZone: { music: "meadow", intensity: 0.2 },
  });
  update(0);
  // The Game changes the music and intensity through the API while inside.
  target.intensity = 0.9;
  for (let i = 0; i < 10; i++) update(i * 0.5);
  assertEquals(target.calls, ['style meadow {"worldSeed":0}', "intensity 0.2", "intensity 0.9"]);
  assertEquals(target.intensity, 0.9);
});

Deno.test("a despawned current zone counts as leaving it", () => {
  const { world, target, update } = setup();
  const zone = spawnRaw(world, { transform: {}, musicZone: { music: "meadow" } });
  update(0);
  world.despawn(zone);
  world.flush();
  update(0);
  update(0);
  assertEquals(target.calls, ['style meadow {"worldSeed":0}', "resume"]);
});

Deno.test("a failing target call is logged and the next change still acts", () => {
  const { world, target, update } = setup();
  spawnRaw(world, { transform: {}, musicZone: { kind: "midi", music: "midi.bad" } });
  const logs = captureLogs();
  try {
    target.failNext = true;
    update(0);
    update(100);
    assertEquals(target.calls, ["resume"]);
    assertEquals(logs.records.filter((r) => r.level === "error").length, 1);
  } finally {
    logs.dispose();
  }
});

Deno.test("a midi zone naming a non-midi Asset logs TAE9813 and plays nothing", () => {
  const sim = createAudioTestSimulation();
  const performed: string[] = [];
  const target = createZoneTarget({
    perform: (request) => performed.push(request.kind),
    gameRequest: () => null,
    intensity: 0,
  });
  const zones = new MusicZones(target, getLogger("music-zones-test"));
  spawnRaw(sim.world, { transform: {}, musicZone: { kind: "midi", music: "audio.theme" } });
  const logs = captureLogs();
  try {
    zones.update(sim.world, { x: 0, y: 0, z: 0 });
    assertEquals(performed, []);
    const errors = logs.records.filter((r) => r.level === "error");
    assertEquals(errors.length, 1);
    assertEquals(JSON.stringify(errors[0]).includes("TAE9813"), true);
  } finally {
    logs.dispose();
  }
});

Deno.test("updateZones drives options.music; without it Music Zones do nothing", () => {
  const sim = createAudioTestSimulation();
  spawnRaw(sim.world, { transform: {}, musicZone: { music: "meadow" } });
  const target = new FakeMusicTarget();
  const core = createFakeCore();
  const sources = createSoundSourcesWith(
    core,
    { sfxPresets: [], synthWorklet: false, music: target },
    {},
  );
  sources.updateZones(sim.world);
  assertEquals(target.calls, ['style meadow {"worldSeed":0}']);
  sources.dispose();
  const silent = createSoundSourcesWith(createFakeCore(), {
    sfxPresets: [],
    synthWorklet: false,
  }, {});
  silent.updateZones(sim.world);
  silent.dispose();
  sim.dispose();
});
