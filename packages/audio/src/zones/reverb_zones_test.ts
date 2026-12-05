import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { FakeConvolverNode } from "../../testing.ts";
import { REVERB_IR_CACHE_SIZE, ReverbSend } from "../mixer/reverb_send.ts";
import { createAudioTestSimulation, spawnRaw } from "../sources/audio_components_test_support.ts";
import { createFakeCore, FAKE_FEEL } from "../sources/fake_audio_test_support.ts";
import { ReverbZones } from "./reverb_zones.ts";

function setup() {
  const sim = createAudioTestSimulation();
  const core = createFakeCore();
  const reverb = new ReverbSend(core.context, core.mixer);
  const zones = new ReverbZones(reverb, core.mixer);
  return { sim, world: sim.world, core, reverb, zones };
}

Deno.test("outside every zone the Audio Feel reverb plays", () => {
  const { world, reverb, zones, core } = setup();
  zones.update(world, { x: 0, y: 0, z: 0 }, FAKE_FEEL);
  assertEquals(reverb.name, "feel");
  assertEquals(reverb.wet, FAKE_FEEL.reverb.wet);
  assertEquals(core.lowpasses, []);
});

Deno.test("the active zone sets its preset, wet × weight and the lerped low-pass", () => {
  const { world, reverb, zones, core } = setup();
  spawnRaw(world, {
    transform: { position: { x: 10, y: 0, z: 0 } },
    reverbZone: { preset: "cave", size: { x: 10, y: 10, z: 10 }, falloff: 2, lowpassHz: 2000 },
  });
  zones.update(world, { x: 10, y: 0, z: 0 }, FAKE_FEEL);
  assertEquals(reverb.name, "cave");
  assertEquals(reverb.wet, 0.3);
  assertEquals(core.lowpasses.at(-1), 2000);

  // 1 m inside the x border with falloff 2: t = 0.5 → weight 0.5.
  zones.update(world, { x: 14, y: 0, z: 0 }, FAKE_FEEL);
  assertAlmostEquals(reverb.wet, 0.15, 1e-12);
  assertAlmostEquals(zones.lowpassHz, 22000 + (2000 - 22000) * 0.5, 1e-9);

  zones.update(world, { x: 30, y: 0, z: 0 }, FAKE_FEEL);
  assertEquals(reverb.name, "feel");
  assertEquals(core.lowpasses.at(-1), 0, "leaving the zone turns the low-pass off");
});

Deno.test("priority beats weight; an explicit wet replaces the preset's", () => {
  const { world, reverb, zones } = setup();
  spawnRaw(world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    reverbZone: { preset: "room", size: { x: 40, y: 40, z: 40 }, falloff: 0 },
  });
  const toyBox = spawnRaw(world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    reverbZone: { preset: "toyBox", size: { x: 4, y: 4, z: 4 }, falloff: 4, priority: 1, wet: 0.5 },
  });
  zones.update(world, { x: 0, y: 0, z: 0 }, FAKE_FEEL);
  assertEquals(reverb.name, "toyBox", "the higher priority wins though its weight is lower");
  assertAlmostEquals(reverb.wet, 0.5 * (0.5 * 0.5 * (3 - 2 * 0.5)), 1e-12);
  world.despawn(toyBox);
  world.flush();
  zones.update(world, { x: 0, y: 0, z: 0 }, FAKE_FEEL);
  assertEquals(reverb.name, "room");
  assertEquals(reverb.wet, 0.16);
});

Deno.test("a lerping Audio Feel decay neither churns IRs nor re-crossfades every Frame", () => {
  const { world, core, reverb, zones } = setup();
  const convolvers = core.fakeContext.nodesOf<FakeConvolverNode>("convolver");
  const listener = { x: 0, y: 0, z: 0 };
  let loads = 0;
  let previous = convolvers.map((convolver) => convolver.buffer);
  for (let frame = 0; frame <= 200; frame++) {
    core.fakeContext.setTime(frame / 60);
    const decayS = 0.9 + (0.6 - 0.9) * (frame / 200);
    zones.update(world, listener, { ...FAKE_FEEL, reverb: { decayS, wet: 0.14 } });
    const buffers = convolvers.map((convolver) => convolver.buffer);
    loads += buffers.filter((buffer, i) => buffer !== previous[i]).length;
    previous = buffers;
  }
  // 0.90 → 0.60 s in 0.05 s steps: 7 distinct IRs at most, never one per Frame.
  assert(reverb.cachedImpulseResponses <= 7, `${reverb.cachedImpulseResponses} IRs`);
  assert(reverb.cachedImpulseResponses <= REVERB_IR_CACHE_SIZE);
  assert(loads <= 7, `${loads} IR loads for a 0.3 s decay change over 200 Frames`);
  assertEquals(reverb.name, "feel");
});
