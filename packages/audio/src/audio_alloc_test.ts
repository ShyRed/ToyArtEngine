/**
 * PERF-05 allocation gates for audio (`deno task test:alloc`, M14 contract §7.3, §19). Run only
 * with `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * - `updateFrame` on the fake context with a full pool of looping spatial voices: the reap scan
 *   and the spatial update with moving Entities and a moving listener. No voice ends here (ending
 *   one needs a play, which allocates its source node), and zones are stubbed:
 *   `sound_sources_alloc_test.ts` gates steady Reverb Zones, Ambience Beds and impacts.
 * - Reverb Zones under a lerping Audio Feel reverb: a decay that moves within one 0.05 s step
 *   keeps its impulse response (no synthesis, no crossfade). Bus trim, stereo width and wet
 *   changes are not gated: each schedules AudioParam automation, which the fake records.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { MAX_VOICES } from "./audio_constants.ts";
import { ReverbSend } from "./mixer/reverb_send.ts";
import type { ResolvedAudioFeel } from "./runtime/runtime_types.ts";
import type { FakePannerNode } from "./testing/fake_nodes.ts";
import { testPreset, testRuntime } from "./runtime/runtime_test_support.ts";
import { createAudioTestSimulation } from "./sources/audio_components_test_support.ts";
import { createFakeCore, FAKE_FEEL } from "./sources/fake_audio_test_support.ts";
import { ReverbZones } from "./zones/reverb_zones.ts";

/** Audio Feels whose reverb decay lerps inside one 0.05 s step (1.40 s). */
const LERPED_REVERB_FEELS: readonly ResolvedAudioFeel[] = Array.from({ length: 8 }, (_, i) => ({
  ...FAKE_FEEL,
  reverb: { decayS: 1.39 + i * 0.002, wet: FAKE_FEEL.reverb.wet },
}));

// Long warm-up: V8 tiers the spatial loop up for a while in a fresh isolate (see input_alloc_test).
const WARMUP = 20_000;

Deno.test({
  name: "updateFrame with 32 spatial voices does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = createSimulation({ plugins: [] });
    const world = simulation.world;
    const { context, runtime } = testRuntime({
      presets: [testPreset("boing", { maxVoices: MAX_VOICES })],
    });
    runtime.setRunning(true);
    const entities = Array.from(
      { length: MAX_VOICES / 2 },
      (_, i) => world.spawn({ transform: { position: { x: i, y: 0, z: -4 } } }),
    );
    for (let i = 0; i < MAX_VOICES / 2; i++) {
      runtime.play("sfx.boing", { entity: entities[i], loop: true });
      runtime.play("sfx.boing", { position: { x: -i, y: 1, z: 20 }, loop: true });
    }
    assert(runtime.stats().voices === MAX_VOICES, "a full pool");
    // Reused pose objects: the glue writes the camera pose in place every Frame.
    const pose = { position: { x: 0, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } };
    const state = { frame: 0 };
    try {
      await assertNoAllocation({
        label: "updateFrame",
        warmUp: WARMUP,
        iteration: () => {
          // Whole numbers only, and no source on the listener: V8 boxes a fractional number (or -0)
          // passed to the AudioParam value setter it does not inline (the fake here, the binding in a
          // browser) into a fresh HeapNumber. That cost belongs to the Web Audio boundary; the spatial
          // update itself computes in place (scratch Vec3, slot fields).
          state.frame = (state.frame + 1) % 8;
          const step = state.frame < 4 ? 1 : -1;
          for (let i = 0; i < entities.length; i += 2) entities[i].transform.position.x += step;
          pose.position.z = state.frame;
          runtime.setListenerPose(pose);
          runtime.updateFrame(world);
        },
      });
    } finally {
      runtime.dispose();
      simulation.dispose();
    }
    assert(
      context.nodesOf<FakePannerNode>("panner").length === MAX_VOICES,
      "every voice is spatial",
    );
  },
});

Deno.test({
  name: "Reverb Zones under a lerping Audio Feel reverb do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = createAudioTestSimulation();
    const core = createFakeCore();
    const reverb = new ReverbSend(core.context, core.mixer);
    const zones = new ReverbZones(reverb, core.mixer);
    const listener = { x: 0, y: 0, z: 0 };
    const state = { frame: 0 };
    zones.update(simulation.world, listener, LERPED_REVERB_FEELS[0]);
    try {
      await assertNoAllocation({
        label: "ReverbZones.update with a lerping feel reverb",
        warmUp: WARMUP,
        iteration: () => {
          state.frame = (state.frame + 1) % 8;
          zones.update(simulation.world, listener, LERPED_REVERB_FEELS[state.frame]);
        },
      });
    } finally {
      reverb.dispose();
      simulation.dispose();
    }
    assert(reverb.cachedImpulseResponses === 1, "one IR for the whole lerp");
  },
});
