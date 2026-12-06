/**
 * PERF-05 allocation gate of Music Zone evaluation (M15 contract invariant 7, §14.2): with zones
 * around a moving Listener that stays in one current zone, and with no zone at all, `update`
 * allocates nothing per Frame. Runs only with `--expose-gc` (`deno task test:alloc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { getLogger } from "@toyart/core";
import type { MusicZoneTarget } from "../runtime/runtime_types.ts";
import { createAudioTestSimulation, spawnRaw } from "../sources/audio_components_test_support.ts";
import { MusicZones } from "./music_zones.ts";

/** A target that only counts calls (none are expected in steady state). */
function countingTarget(): MusicZoneTarget & { calls: number } {
  const target = {
    calls: 0,
    intensity: 0,
    playStyle: () => target.calls++,
    playMidi: () => target.calls++,
    play: () => target.calls++,
    playScore: () => target.calls++,
    stop: () => target.calls++,
    resumeGameMusic: () => target.calls++,
  };
  return target;
}

Deno.test({
  name: "Music Zone evaluation allocates nothing per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const sim = createAudioTestSimulation();
    const world = sim.world;
    for (let i = 0; i < 6; i++) {
      spawnRaw(world, {
        transform: { position: { x: i * 7.5, y: 0, z: 0 } },
        musicZone: {
          shape: i % 2 === 0 ? "box" : "sphere",
          music: "cozy-village",
          area: `area-${i}`,
          priority: i === 2 ? 1 : 0,
        },
      });
    }
    const target = countingTarget();
    const zones = new MusicZones(target, getLogger("music-zones-alloc"));
    const listener = { x: 15, y: 0, z: 0 };
    zones.update(world, listener);
    const entered = target.calls;
    let frame = 0;
    try {
      await assertNoAllocation({
        label: "MusicZones.update with 6 zones, the Listener inside the current one",
        warmUp: 20_000,
        iteration: () => {
          // A fractional wobble inside the priority zone: depths change, the current zone does not.
          listener.x = 15 + 0.37 * Math.sin(++frame * 0.01);
          zones.update(world, listener);
        },
      });
      if (target.calls !== entered) throw new Error("the current zone changed during the gate");

      const empty = createAudioTestSimulation();
      const idle = new MusicZones(countingTarget(), getLogger("music-zones-alloc"));
      idle.update(empty.world, listener);
      await assertNoAllocation({
        label: "MusicZones.update with no musicZone",
        warmUp: 20_000,
        iteration: () => idle.update(empty.world, listener),
      });
      empty.dispose();
    } finally {
      sim.dispose();
    }
  },
});
