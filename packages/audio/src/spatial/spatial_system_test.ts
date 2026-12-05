/**
 * Spatial voices on the fake context (M14 contract §7.3): listener-local panner positions, Entity
 * following, the epsilon, stereo width, panner settings and Quality.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import type { Entity } from "@toyart/core";
import type { FakePannerNode } from "../../testing.ts";
import { MAX_VOICES_LOW } from "../audio_constants.ts";
import { testPreset, testRuntime } from "../runtime/runtime_test_support.ts";

/** A minimal Entity with a transform (the runtime reads `transform.position`). */
function entityAt(x: number, y: number, z: number) {
  return {
    id: 1,
    transform: {
      position: { x, y, z },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      scale: { x: 1, y: 1, z: 1 },
    },
  } as unknown as Entity & { transform: { position: { x: number; y: number; z: number } } };
}

/** A world stand-in where every Entity is alive. */
const WORLD = { isAlive: () => true } as never;

Deno.test("a spatial voice gets its listener-space position at start and when it moves", () => {
  const { context, runtime } = testRuntime();
  runtime.setRunning(true);
  runtime.setListenerPose({
    position: { x: 1_000_000, y: 0, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
  });
  const entity = entityAt(1_000_005, 1, 0);
  runtime.play("sfx.boing", { entity, loop: true });
  const [panner] = context.nodesOf<FakePannerNode>("panner");
  assertAlmostEquals(panner.positionX.value, 0, 1e-9);
  assertAlmostEquals(panner.positionY.value, 1, 1e-9);
  assertAlmostEquals(panner.positionZ.value, -5, 1e-9, "5 m ahead (listener faces +x)");
  entity.transform.position.z = 2; // to the right
  runtime.updateFrame(WORLD);
  assertAlmostEquals(panner.positionX.value, 2, 1e-9);
  assertEquals(panner.distanceModel, "inverse");
  assertEquals(panner.refDistance, 2);
  assertEquals(panner.maxDistance, 30);
  assertEquals(panner.rolloffFactor, 1);
});

Deno.test("moves under the epsilon are not written; listener moves rewrite every voice", () => {
  const { context, runtime } = testRuntime();
  runtime.setRunning(true);
  runtime.play("sfx.boing", { position: { x: 0, y: 0, z: -4 }, loop: true });
  const [panner] = context.nodesOf<FakePannerNode>("panner");
  runtime.updateFrame(WORLD);
  runtime.setListenerPose({ position: { x: 0.004, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } });
  runtime.updateFrame(WORLD);
  assertEquals(panner.positionX.value, 0, "4 mm: no write");
  runtime.setListenerPose({ position: { x: 1, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } });
  runtime.updateFrame(WORLD);
  assertAlmostEquals(panner.positionX.value, -1, 1e-9);
});

Deno.test("stereo width from the Audio Feel narrows the panning and keeps distance", () => {
  const { context, runtime } = testRuntime();
  runtime.setRunning(true);
  runtime.setFeel({
    reverb: { decayS: 1, wet: 0.1 },
    buses: { music: 0, sfx: 0, ui: 0, ambience: 0 },
    listener: "cameraPlane",
    stereoWidth: 0.5,
    sfx: { pitchSemitones: 0, roles: {} },
  });
  runtime.play("sfx.boing", { position: { x: 3, y: 0, z: -4 }, loop: true });
  const [panner] = context.nodesOf<FakePannerNode>("panner");
  const x = panner.positionX.value;
  const z = panner.positionZ.value;
  assertAlmostEquals(Math.hypot(x, z), 5, 1e-9);
  assertAlmostEquals(x / -z, 1.5 / 4, 1e-9);
});

Deno.test("Quality high uses HRTF; low caps the pool at 16 voices", () => {
  const { context, runtime } = testRuntime({ presets: [testPreset("boing", { maxVoices: 32 })] });
  runtime.setRunning(true);
  for (let i = 0; i < 20; i++) {
    runtime.play("sfx.boing", { position: { x: i, y: 0, z: 0 }, loop: true });
  }
  runtime.setQuality("high");
  for (const panner of context.nodesOf<FakePannerNode>("panner")) {
    assertEquals(panner.panningModel, "HRTF");
  }
  runtime.setQuality("low");
  assertEquals(runtime.stats().maxVoices, MAX_VOICES_LOW);
  assertEquals(runtime.stats().voices, MAX_VOICES_LOW);
  assertEquals(context.nodesOf<FakePannerNode>("panner")[0].panningModel, "equalpower");
  runtime.setQuality("medium");
  assertEquals(runtime.stats().maxVoices, 32);
});
