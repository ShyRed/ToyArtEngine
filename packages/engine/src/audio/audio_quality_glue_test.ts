/**
 * Quality and Audio Feel glue (M14 contract §7.3, §13, §16.3): each forwards only on a change, and
 * the runtime maps Quality to the voice cap (`low`: 16) and the panning model (`high`: HRTF).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { AudioQualityLevel, ResolvedAudioFeel } from "@toyart/audio";
import type { FakePannerNode } from "@toyart/audio/testing";
import type { StyleState } from "@toyart/style";
import { audioQualityOf, FeelGlue, QualityGlue } from "./audio_quality_glue.ts";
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

Deno.test("the Audio Feel is forwarded when style's version changes, with its listener mode", () => {
  const { feels, target } = recordingTarget();
  const glue = new FeelGlue();
  const storybook = { listener: "cameraPlane", stereoWidth: 0.5 } as unknown as ResolvedAudioFeel;
  let reads = 0;
  const style = {
    version: 1,
    get preset() {
      reads++;
      return { audio: storybook };
    },
  } as unknown as StyleState & { version: number };
  glue.update(style, target);
  glue.update(style, target);
  assertEquals(feels.length, 1);
  assertEquals(reads, 1, "the preset is materialized only on a version change");
  assertEquals(glue.mode, "cameraPlane");
  style.version = 2;
  glue.update(style, target);
  assertEquals(feels.length, 2);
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
