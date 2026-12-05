/**
 * PERF-05 allocation gate for the engine's per-Frame audio glue (M14 contract §1 I7, §19.1): the
 * Listener pose from an `audioListener` and from the camera's follow target, the impact shell
 * forwarding steady contact events, the TAE9028 check, the Sound Cue Indicator yaw updates, and the
 * Audio Feel glue during a style layer fade that leaves the Audio Feel alone.
 * Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64` (`deno task test:alloc`).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation, type EntityId } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { createAudioPlugin } from "@toyart/audio";
import { createPhysicsPlugin } from "@toyart/physics";
import { createRenderPlugin } from "@toyart/render";
import { createStylePlugin } from "@toyart/style";
import { ImpactGlue } from "./audio_impact_glue.ts";
import { ListenerGlue } from "./audio_listener_glue.ts";
import { FeelGlue } from "./audio_quality_glue.ts";
import { recordingCaptionUi } from "./audio_test_kit.ts";
import { CaptionRouter } from "./audio_ui_glue.ts";
import { ImpactWarnings } from "./impact_warnings.ts";

Deno.test({
  name: "the Listener pose, impact forwarding, TAE9028 check and cue yaws do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = createSimulation({
      validate: false,
      plugins: [
        createStylePlugin(),
        createPhysicsPlugin(),
        createAudioPlugin({}, { headless: true }),
        createRenderPlugin({ mode: "headless" }),
      ],
    });
    const world = simulation.world;
    const player = world.spawn({ transform: { position: { x: 3, y: 1, z: -2 } } });
    world.spawn({ transform: {}, camera: { rig: "follow", follow: player.id, yawDeg: 30 } });
    const ears = world.spawn({ transform: { position: { x: 1, y: 0, z: 1 } }, audioListener: {} });
    const raw: {
      a: EntityId;
      b: EntityId;
      force: number;
      direction: { x: number; y: number; z: number };
    }[] = [];
    for (let i = 0; i < 16; i++) {
      const a = world.spawn({ transform: {}, impactSound: {}, collider: { impactThreshold: 1 } });
      const b = world.spawn({ transform: {} });
      raw.push({ a: a.id, b: b.id, force: 10 + i, direction: { x: 0, y: 1, z: 0 } });
    }
    const listener = new ListenerGlue();
    const impacts = new ImpactGlue();
    const warnings = new ImpactWarnings();
    let forwarded = 0;
    const audio = {
      handleImpacts: (_w: unknown, events: readonly unknown[]) => void (forwarded = events.length),
    };
    const { ui } = recordingCaptionUi();
    const captions = new CaptionRouter();
    captions.attach({
      subtitles: ui.subtitles,
      soundCues: { ...ui.soundCues, update() {} },
    });
    captions.setSoundCues(true);
    for (let id = 64; id < 72; id++) {
      captions.handle({
        id,
        kind: "sound",
        text: "x",
        speaker: null,
        durationS: Infinity,
        yaw: 0,
        indicate: true,
      });
    }
    const voices = { voiceYaw: (id: number) => id === 0 ? NaN : 1 };
    const frame = (mode: "target" | "cameraPlane") => {
      listener.update(world, mode, null);
      impacts.forward(world, raw, audio);
      warnings.check(world);
      captions.updateYaws(voices);
    };
    try {
      frame("target");
      assertEquals(forwarded, 16);
      await assertNoAllocation({
        label: "audio glue Frame with an audioListener",
        warmUp: 5_000,
        iteration: () => frame("target"),
      });
      world.despawn(ears);
      await assertNoAllocation({
        label: "audio glue Frame with the camera target (cameraPlane)",
        warmUp: 5_000,
        iteration: () => frame("cameraPlane"),
      });
      assertEquals(captions.trackedCues, 8);
    } finally {
      simulation.dispose();
    }
  },
});

Deno.test({
  name: "the Audio Feel glue does not allocate while a style blend leaves the Audio Feel alone",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = createSimulation({ validate: false, plugins: [createStylePlugin()] });
    const style = simulation.world.resource("style");
    const feel = new FeelGlue();
    let forwarded = 0;
    const target = { setQuality() {}, setFeel: () => void forwarded++ };
    feel.update(style, target);
    // Long enough to run through warm-up and every measured window.
    style.push({ post: { grain: 0.2 }, outline: { widthPx: 3 } }, {
      blendIn: { durationS: 10_000, ease: "linear" },
    });
    const frame = () => {
      simulation.step(1);
      feel.update(style, target);
    };
    try {
      await assertNoAllocation({
        label: "Audio Feel glue Frame during a layer fade",
        // As in the style.evaluate gate: V8 optimizes the fade's ease late.
        warmUp: 20_000,
        iteration: frame,
      });
      assertEquals(style.transitioning, true, "the fade is still running");
      assertEquals(forwarded, 1, "only the first feel was forwarded");
    } finally {
      simulation.dispose();
    }
  },
});
