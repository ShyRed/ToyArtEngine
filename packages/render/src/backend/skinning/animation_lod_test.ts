/**
 * Animation LOD (ANI-15, PERF-12; M18 contract §10, §19.2): strides by distance × the Quality's
 * `animationLodScale` with the `entity id mod stride` phase, off-screen slots skipped and sampled
 * the Frame they come back, always-full Entities (`playerInput`, `groupCameraTarget`, role
 * `"player"`), `enabled: false`, new bindings, the frustum planes, and render sync's skinned
 * slots counted in `skinnedSampled`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import type { ReadabilityRole } from "../../components/readability.ts";
import { qualitySettings } from "../../quality.ts";
import { modelSyncSetup } from "../models/model_sync_kit.ts";
import {
  alwaysFullAnimation,
  ANIMATION_LOD_MID_M,
  ANIMATION_LOD_NEAR_M,
  AnimationLod,
  type AnimationLodSlot,
  type AnimationLodSource,
  defaultAnimationLodSettings,
  writeFrustumPlanes,
} from "./animation_lod.ts";

/** A perspective projection looking down −z from the origin (view = identity), column-major. */
function perspective(fovDeg = 60, near = 0.1, far = 1000): number[] {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  const zz = (far + near) / (near - far);
  const zw = (2 * far * near) / (near - far);
  return [f, 0, 0, 0, 0, f, 0, 0, 0, 0, zz, -1, 0, 0, zw, 0];
}

/** A source with the camera at the origin; `frustum` false = nothing drawn yet. */
function source(frustum: boolean, level: "low" | "medium" | "high" = "high") {
  const camera = { x: 0, y: 0, z: 0 };
  const view = {
    settings: defaultAnimationLodSettings(),
    quality: () => qualitySettings(level),
    camera: () => camera,
    frustum: { viewProjection: perspective(), origin: { x: 0, y: 0, z: 0 }, valid: frustum },
  } satisfies AnimationLodSource;
  return { view, camera };
}

/** A unit-sized slot at `z` metres in front of the camera (−z). */
function slotAt(
  id: number,
  z: number,
  entity: Record<string, unknown> = {},
  role: ReadabilityRole = "character",
): AnimationLodSlot & { worldPosition: Vec3 } {
  return {
    id,
    samplerSlot: id,
    worldPosition: { x: 0, y: 0, z: -z },
    bounds: { min: { x: -0.5, y: 0, z: -0.5 }, max: { x: 0.5, y: 1, z: 0.5 } },
    object: { scale: { x: 1, y: 1, z: 1 } },
    entity,
    style: { role },
  };
}

/** Runs `frames` Frames; returns how often each slot was sampled. */
function samples(lod: AnimationLod, slots: readonly AnimationLodSlot[], frames: number): number[] {
  const counts = slots.map(() => 0);
  for (let frame = 0; frame < frames; frame++) {
    lod.begin();
    slots.forEach((slot, index) => {
      lod.measure(slot);
      if (lod.shouldSample(slot, alwaysFullAnimation(slot))) counts[index]++;
    });
  }
  return counts;
}

Deno.test("defaults: every Frame below 20 m, every 2nd below 50 m, every 4th beyond", () => {
  assertEquals([ANIMATION_LOD_NEAR_M, ANIMATION_LOD_MID_M], [20, 50]);
  assertEquals(defaultAnimationLodSettings(), { enabled: true, nearM: 20, midM: 50 });
  const lod = new AnimationLod();
  lod.attach(source(false).view);
  assertEquals(samples(lod, [slotAt(0, 10), slotAt(0, 30), slotAt(0, 80)], 8), [8, 4, 2]);
  assertEquals(lod.sampled, 3, "Frame 8 is phase 0 of every stride: all three");
  samples(lod, [slotAt(0, 10), slotAt(0, 30), slotAt(0, 80)], 1);
  assertEquals(lod.sampled, 1, "Frame 9: only the near slot");
});

Deno.test("the stride phase is the entity id mod stride: far slots spread across Frames", () => {
  const lod = new AnimationLod();
  lod.attach(source(false).view);
  const slots = [0, 1, 2, 3].map((id) => slotAt(id, 100));
  const perFrame: number[] = [];
  for (let frame = 0; frame < 4; frame++) {
    lod.begin();
    for (const slot of slots) {
      lod.measure(slot);
      lod.shouldSample(slot, false);
    }
    perFrame.push(lod.sampled);
  }
  assertEquals(perFrame, [1, 1, 1, 1], "one of four far slots per Frame");
});

Deno.test("distances scale with the Quality's animationLodScale (low 0.5)", () => {
  const high = new AnimationLod();
  high.attach(source(false, "high").view);
  const low = new AnimationLod();
  low.attach(source(false, "low").view);
  const slots = [slotAt(0, 15), slotAt(0, 30)];
  assertEquals(samples(high, slots, 8), [8, 4]);
  assertEquals(samples(low, slots, 8), [4, 2], "10 m and 25 m on low");
  assertEquals(qualitySettings("medium").animationLodScale, 0.75);
});

Deno.test("off screen: never sampled; back on screen it is sampled that Frame", () => {
  const lod = new AnimationLod();
  lod.attach(source(true).view);
  const behind = slotAt(0, -10); // z = +10: behind the camera
  const aside = slotAt(1, 10);
  aside.worldPosition.x = 100; // far outside the 60° view
  const inside = slotAt(2, 10);
  assertEquals(samples(lod, [behind, aside, inside], 6), [0, 0, 6]);
  // Back on screen far away (stride 4, phase 0 is not this Frame): sampled at once.
  behind.worldPosition.z = -100;
  lod.begin();
  lod.measure(behind);
  assert(lod.shouldSample(behind, false), "sampled the Frame it re-enters");
  // A sphere that only touches the frustum counts as on screen (bounds × 1.1).
  const edge = slotAt(3, 10);
  edge.worldPosition.x = 10 * Math.tan(Math.PI / 6) + 0.6;
  assertEquals(samples(lod, [edge], 1), [1]);
});

Deno.test("always every Frame: playerInput, groupCameraTarget and role player, even off screen", () => {
  const lod = new AnimationLod();
  lod.attach(source(true).view);
  const own = slotAt(0, -80, { playerInput: {} });
  const groupTarget = slotAt(1, 80, { groupCameraTarget: { weight: 1 } });
  const player = slotAt(2, 80, {}, "player");
  const npc = slotAt(3, 80, {}, "character");
  assertEquals(samples(lod, [own, groupTarget, player, npc], 8), [8, 8, 8, 2]);
});

Deno.test("enabled false, or no source: every slot every Frame, off screen included", () => {
  const { view } = source(true);
  view.settings.enabled = false;
  const lod = new AnimationLod();
  lod.attach(view);
  assertEquals(samples(lod, [slotAt(0, 80), slotAt(1, -80)], 4), [4, 4]);
  assertEquals(samples(new AnimationLod(), [slotAt(0, 80)], 3), [3]);
});

Deno.test("a new binding (markPending) is sampled at the next Frame whatever its stride", () => {
  const lod = new AnimationLod();
  lod.attach(source(false).view);
  const far = slotAt(1, 100); // phase 1 of 4
  lod.begin(); // Frame 1: phase 1 → sampled anyway
  lod.measure(far);
  lod.shouldSample(far, false);
  lod.begin(); // Frame 2: not its phase
  lod.measure(far);
  assertEquals(lod.shouldSample(far, false), false);
  lod.markPending(far.samplerSlot);
  lod.markPending(40); // grows the flags
  lod.begin();
  lod.measure(far);
  assertEquals(lod.shouldSample(far, false), true);
});

Deno.test("writeFrustumPlanes: normalized side and far planes, inside ≥ 0", () => {
  const planes = new Float64Array(20);
  writeFrustumPlanes(perspective(90, 0.1, 100), planes);
  const distance = (i: number, x: number, y: number, z: number) =>
    planes[i] * x + planes[i + 1] * y + planes[i + 2] * z + planes[i + 3];
  for (let i = 0; i < 20; i += 4) {
    const length = Math.hypot(planes[i], planes[i + 1], planes[i + 2]);
    assert(Math.abs(length - 1) < 1e-9, `plane ${i / 4} normalized`);
    assert(distance(i, 0, 0, -10) > 0, `the view axis is inside plane ${i / 4}`);
  }
  assert(distance(0, -20, 0, -10) < 0, "left of a 90° view");
  assert(distance(16, 0, 0, -200) < 0, "beyond the far plane");
});

Deno.test("render sync samples skinned slots by Animation LOD and reports skinnedSampled", async () => {
  const graph = {
    id: "anim.toy",
    clipNames: ["idle", "walk"],
    morphNames: [],
    layerMasks: [null],
    layerAdditive: [false],
  };
  const setup = await modelSyncSetup(undefined, { "anim.toy": graph });
  const world = setup.simulation.world;
  const spawnAt = (z: number, extra: Record<string, unknown> = {}) =>
    world.spawn({
      transform: { position: { x: 0, y: 0, z } },
      model: { asset: "mesh.char-windup-toy" },
      animator: { graph: "anim.toy" },
      animatorPose: { poses: [{ clip: "walk", time: 0.25, weight: 1, layer: 0 }] },
      ...extra,
    } as never);
  spawnAt(-5);
  spawnAt(-100);
  spawnAt(-100, { readability: { role: "player" } });
  const { view } = source(false);
  const lod = setup.sync.skinning.lod;
  setup.sync.skinning.attach(view, setup.sync.hulls);
  setup.run();
  await setup.settle();
  setup.run(); // binds: every new binding is sampled at once
  assertEquals(lod.sampled, 3);
  const perFrame: number[] = [];
  for (let frame = 0; frame < 4; frame++) {
    setup.frameOnly(0.5);
    perFrame.push(lod.sampled);
  }
  // The near toy and the player every Frame; the far toy one Frame in four.
  assertEquals(perFrame.reduce((sum, count) => sum + count, 0), 4 * 2 + 1);
});
