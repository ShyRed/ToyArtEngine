/**
 * Quality and Audio Feel glue (M14 contract §7.3, §13, §16.3): each forwards only on a change, and
 * the runtime maps Quality to the voice cap (`low`: 16) and the panning model (`high`: HRTF).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import type { AudioQualityLevel, ResolvedAudioFeel } from "@toyart/audio";
import type { FakePannerNode } from "@toyart/audio/testing";
import { createStylePlugin, type StyleState } from "@toyart/style";
import {
  audioQualityOf,
  FEEL_THROTTLE_FRAMES,
  FeelGlue,
  QualityGlue,
} from "./audio_quality_glue.ts";
import { runningAudio, stepFrames } from "./audio_test_kit.ts";

function recordingTarget() {
  const qualities: AudioQualityLevel[] = [];
  const feels: ResolvedAudioFeel[] = [];
  return {
    qualities,
    feels,
    target: {
      setQuality: (level: AudioQualityLevel) => void qualities.push(level),
      setFeel: (feel: ResolvedAudioFeel) => void feels.push(feel),
    },
  };
}

Deno.test("render Quality Presets map to the audio levels of the same name", () => {
  assertEquals(["low", "medium", "high"].map((level) => audioQualityOf(level as "low")), [
    "low",
    "medium",
    "high",
  ]);
});

Deno.test("Quality is forwarded once per change", () => {
  const { qualities, target } = recordingTarget();
  const glue = new QualityGlue();
  for (const level of ["high", "high", "low", "low", "medium"] as const) glue.update(level, target);
  assertEquals(qualities, ["high", "low", "medium"]);
});

Deno.test("Quality also reaches the audio Asset loader once per change (M18 §11)", () => {
  const { target } = recordingTarget();
  const loader = recordingTarget();
  const glue = new QualityGlue();
  for (const level of ["high", "low", "low", "medium"] as const) {
    glue.update(level, target, loader.target);
  }
  assertEquals(loader.qualities, ["high", "low", "medium"]);
});

/** A headless Simulation with the style Plugin and a `style` view that counts preset reads. */
function styleSimulation() {
  const simulation = createSimulation({ validate: false, plugins: [createStylePlugin()] });
  const style = simulation.world.resource("style");
  const counted = {
    reads: 0,
    get version() {
      return style.version;
    },
    get vector() {
      return style.vector;
    },
    get preset() {
      counted.reads++;
      return style.preset;
    },
  };
  return { simulation, style, view: counted as unknown as StyleState, counted };
}

Deno.test("the Audio Feel is forwarded on a style change, with its listener mode", () => {
  const { simulation, style, view, counted } = styleSimulation();
  try {
    const { feels, target } = recordingTarget();
    const glue = new FeelGlue();
    glue.update(view, target);
    glue.update(view, target);
    assertEquals(feels.length, 1);
    assertEquals(counted.reads, 1, "the preset is read only to forward");
    assertEquals(glue.mode, "target");
    style.set("storybook");
    glue.update(view, target);
    assertEquals(feels.length, 2, "a change after quiet Frames is forwarded at once");
    assertEquals(glue.mode, "cameraPlane");
    assertEquals(feels[1].stereoWidth, 0.5);
    assertEquals(
      feels.map((feel) => feel.musicStyle),
      ["cozy-village", "bouncy-meadow"],
      "the Music Style playStyle() defaults to (M15 §11.2)",
    );
  } finally {
    simulation.dispose();
  }
});

Deno.test("a style transition forwards the Audio Feel throttled, then its final value", () => {
  const { simulation, style, view, counted } = styleSimulation();
  try {
    const { feels, target } = recordingTarget();
    const glue = new FeelGlue();
    glue.update(view, target);
    style.transition("storybook", { durationS: 1, ease: "linear" });
    for (let frame = 0; frame < 60 + FEEL_THROTTLE_FRAMES; frame++) {
      simulation.step(1);
      glue.update(view, target);
    }
    assert(style.transitioning === false, "the transition finished");
    assert(feels.length >= 60 / FEEL_THROTTLE_FRAMES, `${feels.length} forwards`);
    assert(feels.length <= 60 / FEEL_THROTTLE_FRAMES + 3, `${feels.length} forwards`);
    assertEquals(counted.reads, feels.length, "the preset is read only to forward");
    assertEquals(feels.at(-1)!.stereoWidth, 0.5, "the final feel arrives");
    assertEquals(glue.mode, "cameraPlane");
  } finally {
    simulation.dispose();
  }
});

Deno.test("a blend that leaves the Audio Feel alone reads the preset only when it settles", () => {
  const { simulation, style, view, counted } = styleSimulation();
  try {
    const { feels, target } = recordingTarget();
    const glue = new FeelGlue();
    glue.update(view, target);
    simulation.step(10);
    style.push({ post: { grain: 0.2 } }, { blendIn: { durationS: 1, ease: "linear" } });
    for (let frame = 0; frame < 60 + FEEL_THROTTLE_FRAMES; frame++) {
      simulation.step(1);
      glue.update(view, target);
    }
    assertEquals(feels.length, 1, "nothing new to forward");
    assertEquals(counted.reads, 3, "the first read, the blend's first change and its end");
  } finally {
    simulation.dispose();
  }
});

Deno.test("the runtime caps voices at 16 on low and pans HRTF on high", async () => {
  const { simulation, audio, context } = runningAudio();
  const glue = new QualityGlue();
  glue.update("low", audio);
  assertEquals(audio.stats().maxVoices, 16);
  glue.update("high", audio);
  assertEquals(audio.stats().maxVoices, 32);
  audio.play("sfx.boing", { position: { x: 2, y: 0, z: 0 } });
  await stepFrames(simulation, 6);
  const panners = context.nodesOf<FakePannerNode>("panner");
  assertEquals(panners.length > 0, true, "a spatial voice got a panner");
  assertEquals(panners.every((panner) => panner.panningModel === "HRTF"), true);
  glue.update("medium", audio);
  assertEquals(panners.every((panner) => panner.panningModel === "equalpower"), true);
  simulation.dispose();
});
