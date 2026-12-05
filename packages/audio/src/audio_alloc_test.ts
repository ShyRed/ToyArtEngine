/**
 * PERF-05 allocation gate for audio (`deno task test:alloc`, M14 contract §7.3, §19): the per-Frame
 * `updateFrame` on the fake context with a full pool of spatial voices (voice reaping, the spatial
 * update with moving Entities and a moving listener, zones). Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { MAX_VOICES } from "./audio_constants.ts";
import type { FakePannerNode } from "./testing/fake_nodes.ts";
import { testPreset, testRuntime } from "./runtime/runtime_test_support.ts";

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
