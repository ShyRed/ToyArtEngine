/**
 * PERF-05 allocation gates for the M18 per-Frame render work (M18 contract I2, §19.2): the Dynamic
 * Resolution controller, Adaptive Quality, the Screen Flash and Luminance Guard driver and the
 * camera lag scale of the follow springs allocate nothing per Frame. Runs only under
 * `deno test --v8-flags=--expose-gc` (`deno task test:alloc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { RendererFacade } from "../renderer_facade.ts";
import { FlashFrame, type FlashSource } from "./flash/flash_frame.ts";
import type { GuardInput } from "./flash/flash_guard.ts";
import { createPostUniforms } from "./post/post_uniforms.ts";
import { recordingThree } from "./post/recording_tsl.ts";
import { type AdaptiveFrameSample, AdaptiveQuality } from "./quality/adaptive_quality.ts";
import {
  DynamicResolutionController,
  type DynamicResolutionState,
} from "./quality/dynamic_resolution.ts";
import { scaleSpringLag } from "./rigs/camera_lag.ts";
import type { RigFrame } from "./rigs/rig_types.ts";

/**
 * Long enough for the optimizing tier: the mid tier boxes some doubles of these controllers, and a
 * running Game reaches the optimized code within seconds.
 */
const WARM_UP = 20_000;

Deno.test({
  name: "dynamic resolution and Adaptive Quality do not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const state: DynamicResolutionState = { enabled: true, scale: 1, ceiling: 1 };
    const dynamic = new DynamicResolutionController(state);
    const adaptive = new AdaptiveQuality("medium");
    const sample: AdaptiveFrameSample = {
      intervalMs: 16.7,
      targetMs: 1000 / 60,
      gpuMs: 5.1,
      frameWorkMs: 3.3,
      dynamicAtFloor: false,
      dynamicAtCeiling: true,
      targetRelaxed: false,
    };
    let step = 0;
    await assertNoAllocation({
      label: "DynamicResolutionController.frame + AdaptiveQuality.frame",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => {
        sample.intervalMs = (step++ & 1023) < 512 ? 16.7 : 31.3; // slow and fast phases
        dynamic.frame(sample);
        sample.dynamicAtFloor = dynamic.atFloor;
        sample.dynamicAtCeiling = dynamic.atCeiling;
        adaptive.frame(sample, true);
      },
    });
  },
});

Deno.test({
  name: "FlashFrame and the Luminance Guard do not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const clock = new Float64Array(1); // writes to a plain object field box a double here
    const renderer = new RendererFacade("high", 1, () => clock[0]);
    // The Renderer's flash state and stats, read on the gate's clock (the browser's clock is
    // performance.now(), whose result V8 allocates once per Frame outside these gates).
    const source: FlashSource = {
      flashState: renderer.flashState,
      mutableFlashStats: renderer.mutableFlashStats,
      readNow: (out) => {
        out.nowMs = clock[0];
      },
      luminanceReadback: true,
    };
    const uniforms = createPostUniforms(recordingThree().three);
    const flash = new FlashFrame(source, uniforms, () => {});
    const measured: GuardInput = { nowMs: 0, inputL: 0, outputL: 0 };
    let step = 0;
    await assertNoAllocation({
      label: "FlashFrame.beforeDraw + LuminanceGuard.measure (calm scene, guard at rest)",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => {
        clock[0] += 16.7;
        flash.beforeDraw();
        measured.nowMs = clock[0];
        measured.inputL = 0.3 + (step++ & 7) * 0.01; // small changes, no onset
        measured.outputL = measured.inputL;
        flash.guard.measure(measured);
      },
    });
  },
});

Deno.test({
  name: "the camera lag scale of the follow springs does not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    // ThreeQuarterRig.update itself allocates in this harness before M18 too (an open issue);
    // the gate covers what M18 adds to every rig and the Group Camera.
    const frame: Pick<RigFrame, "lagScale"> = { lagScale: 0.5 };
    const style = { stiffness: 120.5, damping: 20.5, mass: 1 };
    const out = { stiffness: 0.5, damping: 0.5, mass: 1 };
    const checked = new Float64Array(1).fill(0);
    let step = 0;
    await assertNoAllocation({
      label: "scaleSpringLag (lagScale 0.5 and 0.75)",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => {
        if ((step++ & 1023) === 0) frame.lagScale = frame.lagScale === 0.5 ? 0.75 : 0.5;
        if (scaleSpringLag(out, style, frame).stiffness > checked[0]) checked[0] = out.stiffness;
      },
    });
  },
});
