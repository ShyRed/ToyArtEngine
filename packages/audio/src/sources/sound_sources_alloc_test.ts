/**
 * PERF-05 allocation gate of the sound sources (M14 contract §19.1, invariant 7): Reverb Zone
 * evaluation, Ambience Beds and emitter timers, and impact handling of steady contacts allocate
 * nothing per Frame after warm-up. Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import type { ContactImpactEvent, ImpactBodyInfo } from "../runtime/runtime_types.ts";
import { createAudioTestSimulation, spawnRaw } from "./audio_components_test_support.ts";
import { FakeAudioBuffer } from "../../testing.ts";
import { createFakeCore } from "./fake_audio_test_support.ts";
import { createSoundSourcesWith } from "./sound_sources.ts";

Deno.test({
  name: "zones, ambience and steady impacts allocate nothing per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const sim = createAudioTestSimulation();
    const world = sim.world;
    const core = createFakeCore();
    const bed = new FakeAudioBuffer({
      numberOfChannels: 1,
      length: 64,
      sampleRate: 48000,
    }) as unknown as AudioBuffer;
    Object.assign(core, { loadBuffer: () => Promise.resolve(bed) });
    const sources = createSoundSourcesWith(core, { sfxPresets: [], synthWorklet: false }, {});
    // The listener stays at the origin, inside every zone's falloff ramp (fractional weights).
    for (let i = 0; i < 4; i++) {
      spawnRaw(world, {
        transform: { position: { x: 9.3 + i * 0.1, y: 0, z: 0 } },
        reverbZone: {
          preset: i % 2 === 0 ? "room" : "cave",
          size: { x: 20, y: 10, z: 20 },
          lowpassHz: i === 0 ? 2000 : 0,
        },
      });
    }
    spawnRaw(world, {
      uid: { value: "gate-garden" },
      transform: { position: { x: 8.5, y: 0, z: 0 } },
      ambienceZone: {
        bed: "audio.garden-bed",
        emitters: [{ sound: "sfx.plink", minIntervalS: 600, maxIntervalS: 600 }],
      },
    });
    const floor = spawnRaw(world, { transform: {} });
    const events: ContactImpactEvent[] = [];
    for (let i = 0; i < 16; i++) {
      const block = spawnRaw(world, { transform: {}, impactSound: {} });
      events.push({ a: floor, b: block, force: 20 + i, direction: { x: 0, y: 1, z: 0 } });
    }
    const bodies: ImpactBodyInfo = { familyOf: () => "wood", isDynamic: () => true };
    // First Frames: start the bed and play the first impacts (allowed to allocate).
    for (let i = 0; i < 3; i++) {
      sources.updateZones(world);
      sources.handleImpacts(world, events, bodies);
      await new Promise((done) => setTimeout(done, 0));
    }
    try {
      await assertNoAllocation({
        label: "updateZones + handleImpacts with 4 Reverb Zones, a bed and 16 held contacts",
        warmUp: 20_000,
        iteration: () => {
          core.fakeContext.advance(1 / 60);
          sources.updateZones(world);
          sources.handleImpacts(world, events, bodies);
        },
      });
    } finally {
      sources.dispose();
      sim.dispose();
    }
  },
});
