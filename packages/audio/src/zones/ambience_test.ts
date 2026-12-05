import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import type { Vec3, World } from "@toyart/core";
import { createAudioTestSimulation, spawnRaw } from "../sources/audio_components_test_support.ts";
import { SILENCE_DB } from "../sources/decibels.ts";
import { FakeAudioBuffer } from "../../testing.ts";
import { createFakeCore, type FakeCore } from "../sources/fake_audio_test_support.ts";
import { Ambience, AMBIENCE_BED_STOP_S, AMBIENCE_FADE_S, MAX_AMBIENCE_BEDS } from "./ambience.ts";

const bedBuffer = new FakeAudioBuffer({
  numberOfChannels: 1,
  length: 100,
  sampleRate: 48000,
}) as unknown as AudioBuffer;

function setup() {
  const sim = createAudioTestSimulation();
  const core = createFakeCore();
  const requested: string[] = [];
  const ambience = new Ambience(core, (sound) => {
    requested.push(sound);
    return bedBuffer;
  });
  return { world: sim.world, core, ambience, requested };
}

function step(core: FakeCore, ambience: Ambience, world: World, listener: Vec3, dt: number): void {
  core.fakeContext.advance(dt);
  ambience.update(world, listener);
}

Deno.test("a bed starts silent, ramps to bedVolumeDb + 20·log10(weight) and stops after fading out", () => {
  const { world, core, ambience, requested } = setup();
  spawnRaw(world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    ambienceZone: { bed: "audio.garden-bed", bedVolumeDb: -3, size: { x: 20, y: 8, z: 20 } },
  });
  ambience.update(world, { x: 0, y: 0, z: 0 });
  assertEquals(requested, ["audio.garden-bed"]);
  assertEquals(core.beds.length, 1);
  const bed = core.beds[0];
  assertEquals(bed.volumes.at(-1), { volumeDb: -3, rampS: AMBIENCE_FADE_S });

  // y half-size 4, falloff 3: 1.5 m inside the top → t = 0.5 → weight 0.5.
  step(core, ambience, world, { x: 0, y: 2.5, z: 0 }, 0.1);
  assertAlmostEquals(bed.volumes.at(-1)!.volumeDb, -3 + 20 * Math.log10(0.5), 1e-9);

  step(core, ambience, world, { x: 50, y: 0, z: 0 }, 0.1);
  assertEquals(bed.volumes.at(-1)!.volumeDb, SILENCE_DB);
  step(core, ambience, world, { x: 50, y: 0, z: 0 }, AMBIENCE_FADE_S + AMBIENCE_BED_STOP_S - 0.5);
  assert(bed.playing, "still fading");
  step(core, ambience, world, { x: 50, y: 0, z: 0 }, 1);
  assertEquals(bed.playing, false);
  assertEquals(ambience.playingBeds, 0);

  step(core, ambience, world, { x: 0, y: 0, z: 0 }, 0.1);
  assertEquals(core.beds.length, 2, "re-entering starts a new bed");
});

Deno.test("at most four beds play: the loudest weights", () => {
  const { world, core, ambience, requested } = setup();
  for (let i = 0; i < MAX_AMBIENCE_BEDS + 1; i++) {
    // Zone i is centred i m away along x, so zone 4 has the lowest weight at the origin.
    spawnRaw(world, {
      transform: { position: { x: i, y: 0, z: 0 } },
      ambienceZone: { bed: `audio.bed-${i}`, size: { x: 12, y: 8, z: 12 }, falloff: 6 },
    });
  }
  ambience.update(world, { x: 0, y: 0, z: 0 });
  assertEquals(core.beds.length, MAX_AMBIENCE_BEDS);
  assertEquals(ambience.playingBeds, MAX_AMBIENCE_BEDS);
  assertEquals(requested, ["audio.bed-0", "audio.bed-1", "audio.bed-2", "audio.bed-3"]);
});

Deno.test("a despawned zone's bed fades out", () => {
  const { world, core, ambience } = setup();
  const zone = spawnRaw(world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    ambienceZone: { bed: "sfx.whoosh" },
  });
  ambience.update(world, { x: 0, y: 0, z: 0 });
  world.despawn(zone);
  world.flush();
  ambience.update(world, { x: 0, y: 0, z: 0 });
  assertEquals(core.beds[0].stoppedWithFadeS, AMBIENCE_FADE_S);
});

function emitterRun(uid: string): { times: number[]; plays: FakeCore["plays"] } {
  const { world, core, ambience } = setup();
  spawnRaw(world, {
    uid: { value: uid },
    transform: { position: { x: 0, y: 0, z: 0 } },
    ambienceZone: {
      size: { x: 100, y: 20, z: 100 },
      emitters: [{
        sound: "sfx.plink",
        minIntervalS: 1,
        maxIntervalS: 2,
        volumeDb: -6,
        volumeJitterDb: 3,
        minDistance: 4,
        maxDistance: 12,
      }],
    },
  });
  const listener = { x: 5, y: 1, z: -5 };
  const times: number[] = [];
  for (let i = 0; i < 400; i++) {
    const before = core.plays.length;
    step(core, ambience, world, listener, 0.05);
    if (core.plays.length > before) times.push(core.fakeContext.currentTime);
  }
  return { times, plays: core.plays };
}

Deno.test("emitters fire at seeded intervals around the listener on the ambience bus", () => {
  const first = emitterRun("zone-garden");
  const again = emitterRun("zone-garden");
  assertEquals(again.times, first.times, "the same Stable ID gives the same timing");
  assertEquals(again.plays, first.plays);
  assertNotEquals(emitterRun("zone-other").times, first.times);

  assert(first.times.length >= 8 && first.times.length <= 21, `${first.times.length} fires`);
  for (let i = 1; i < first.times.length; i++) {
    const gap = first.times[i] - first.times[i - 1];
    assert(gap >= 1 - 1e-9 && gap <= 2 + 0.05 + 1e-9, `gap ${gap}`);
  }
  for (const play of first.plays) {
    assertEquals(play.sound, "sfx.plink");
    assertEquals(play.request.bus, "ambience");
    assertEquals(play.request.priority, 64);
    const volume = play.request.volumeDb!;
    assert(volume >= -9 && volume <= -3, `volume ${volume}`);
    const position = play.request.spatial!.position!;
    const distance = Math.hypot(position.x - 5, position.z + 5);
    assert(distance >= 4 - 1e-9 && distance <= 12 + 1e-9, `distance ${distance}`);
    assert(position.y >= 1 && position.y <= 4, `height ${position.y}`);
  }
});
