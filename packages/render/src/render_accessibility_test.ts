/**
 * `renderer.accessibility` in the camera rigs and the post graph (A11Y-04, A11Y-09; M18 contract
 * §13.1, §13.4): `cameraLagScale` halves the follow spring's lag (time to 90 % of a step) and the
 * Group Camera's catch-up time, `tiltShiftScale` halves the DoF blur uniforms and `bloomScale` the
 * bloom strength, all clamped where read.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  createSimulation,
  defineComponent,
  definePlugin,
  type EntityId,
  field,
  springStep,
  vec3,
  type World,
} from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { cameraStyleFromVector, createCameraStyleValues } from "./camera/camera_params.ts";
import { GROUP_CAMERA_DEFAULTS } from "./camera/group_framing_constants.ts";
import { createRenderPlugin } from "./render_plugin.ts";
import { RendererFacade } from "./renderer_facade.ts";
import {
  CAMERA_LAG_SCALE_MIN,
  clampCameraLagScale,
  scaleSpringLag,
} from "./backend/rigs/camera_lag.ts";
import { GroupFollow } from "./backend/rigs/group_follow.ts";
import { createRigPose, type RigFrame } from "./backend/rigs/rig_types.ts";
import { ThreeQuarterRig } from "./backend/rigs/three_quarter_rig.ts";
import { applyPostAccessibility, createPostUniforms } from "./backend/post/post_uniforms.ts";
import { recordingThree } from "./backend/post/recording_tsl.ts";

const PlayerInputStandIn = defineComponent("playerInput", {
  doc: "Test stand-in for the engine's playerInput.",
  fields: { slot: field.integer({ default: 0, min: 0, max: 3 }) },
});

function rigFrame(world: World, camera: RigFrame["camera"]): RigFrame {
  return {
    camera,
    followed: vec3.create(),
    followedId: null as EntityId | null,
    own: vec3.create(),
    cameraStyle: cameraStyleFromVector(world.resource("style").vector, createCameraStyleValues()),
    dt: 1 / 60,
    snap: true,
    aspect: 16 / 9,
    physics: undefined,
    bounds: undefined,
    groupDistance: 0,
  };
}

/** Seconds until the three-quarter rig's aim covers 90 % of a 20 m step (no look-ahead). */
function timeTo90(lagScale: number): number {
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const camera = sim.world.spawn({ transform: {}, camera: {} });
  const frame = rigFrame(sim.world, camera);
  (frame.cameraStyle as { lookAhead: number }).lookAhead = 0;
  frame.lagScale = lagScale;
  const rig = new ThreeQuarterRig();
  const out = createRigPose();
  rig.update(frame, out); // snap at the origin
  const start = out.target.x;
  frame.snap = false;
  frame.followed.x = 20;
  // The settled aim: run long enough for the spring to rest.
  const probe = new ThreeQuarterRig();
  const settledFrame = { ...frame, snap: true };
  probe.update(settledFrame, createRigPose());
  settledFrame.snap = false;
  const settled = createRigPose();
  for (let step = 0; step < 6000; step++) probe.update(settledFrame, settled);
  const goal = settled.target.x;
  for (let step = 1; step < 6000; step++) {
    rig.update(frame, out);
    if ((out.target.x - start) >= 0.9 * (goal - start)) {
      sim.dispose();
      return step / 60;
    }
  }
  sim.dispose();
  throw new Error("the rig never reached 90 %");
}

Deno.test("camera lag: lag scale 0.5 halves the follow spring's time to 90 % of a step", () => {
  const full = timeTo90(1);
  const half = timeTo90(0.5);
  assert(full > 0.1, `the style's spring has a visible lag (${full} s)`);
  assertAlmostEquals(half / full, 0.5, 0.1);
});

Deno.test("camera lag: stiffness ÷ s², damping ÷ s keeps the damping ratio; clamped to 0.25..1", () => {
  const out = { stiffness: 0, damping: 0, mass: 0 };
  scaleSpringLag(out, { stiffness: 120, damping: 20, mass: 1 }, { lagScale: 0.5 });
  assertEquals(out, { stiffness: 480, damping: 40, mass: 1 });
  const ratio = (p: typeof out) => p.damping / (2 * Math.sqrt(p.stiffness * p.mass));
  assertAlmostEquals(ratio(out), ratio({ stiffness: 120, damping: 20, mass: 1 }), 1e-12);
  scaleSpringLag(out, { stiffness: 120, damping: 20, mass: 1 }, {});
  assertEquals(out, { stiffness: 120, damping: 20, mass: 1 });
  assertEquals(
    [clampCameraLagScale(0), clampCameraLagScale(2), clampCameraLagScale(NaN)],
    [CAMERA_LAG_SCALE_MIN, 1, 1],
  );
  // The spring itself: one step of the scaled spring equals two steps of the plain one at half
  // the time scale (same curve, twice as fast).
  const plain = { value: 0, velocity: 0 };
  const fast = { value: 0, velocity: 0 };
  scaleSpringLag(out, { stiffness: 120, damping: 20, mass: 1 }, { lagScale: 0.5 });
  for (let i = 0; i < 120; i++) {
    springStep(plain, 1, { stiffness: 120, damping: 20, mass: 1 }, 1 / 240);
  }
  for (let i = 0; i < 120; i++) springStep(fast, 1, out, 1 / 480);
  assertAlmostEquals(fast.value, plain.value, 1e-9);
});

Deno.test("camera lag: the Group Camera's catch-up time scales with the lag scale", () => {
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createRenderPlugin({ mode: "headless" }),
      definePlugin({ name: "test", components: [PlayerInputStandIn] }),
    ],
  });
  const world = sim.world;
  const camera = world.spawn({ transform: {}, camera: {}, groupCamera: {} });
  const frame = rigFrame(world, camera);
  const spawn = (x: number, slot: number) =>
    world.spawn(
      { transform: { position: { x, y: 0, z: 0 } }, playerInput: { slot } } as Parameters<
        World["spawn"]
      >[0],
    );
  const a = spawn(0, 0);
  spawn(0, 1);
  world.flush();
  const follow = new GroupFollow(world);
  follow.apply(frame, "threeQuarter", { slotOf: () => undefined });
  a.transform!.position.x = 4;
  frame.snap = false;
  frame.lagScale = 0.5;
  follow.apply(frame, "threeQuarter", { slotOf: () => undefined });
  // Lag 0.5: the rate doubles, one 1/60 s Frame moves as far as 1/30 s at lag 1.
  const expected = 2 * (1 - Math.exp(-GROUP_CAMERA_DEFAULTS.centreLambda / 30));
  assertAlmostEquals(frame.followed.x, expected, 1e-9);
  sim.dispose();
});

Deno.test("post: tiltShiftScale halves the DoF blur uniforms, bloomScale the bloom strength", () => {
  const uniforms = createPostUniforms(recordingThree().three);
  const reset = () => {
    uniforms.dofTiltMaxBlurPx.value = 8;
    uniforms.dofStageMaxBlurPx.value = 6;
    uniforms.dofStageForegroundBlurPx.value = 4;
    uniforms.bloomStrength.value = 0.8;
  };
  reset();
  applyPostAccessibility(uniforms, { tiltShiftScale: 0.5, bloomScale: 0.5 });
  assertEquals(
    [
      uniforms.dofTiltMaxBlurPx.value,
      uniforms.dofStageMaxBlurPx.value,
      uniforms.dofStageForegroundBlurPx.value,
      uniforms.bloomStrength.value,
    ],
    [4, 3, 2, 0.4],
  );
  reset();
  applyPostAccessibility(uniforms, { tiltShiftScale: 7, bloomScale: -1 }); // clamped to 1 and 0
  assertEquals([uniforms.dofTiltMaxBlurPx.value, uniforms.bloomStrength.value], [8, 0]);
  reset();
  applyPostAccessibility(uniforms, undefined);
  assertEquals(uniforms.dofTiltMaxBlurPx.value, 8);
});

Deno.test("the Renderer's accessibility knobs reach the rigs and the post graph through one handle", () => {
  const renderer = new RendererFacade("high", 1);
  renderer.accessibility.cameraLagScale = 0.5;
  renderer.accessibility.tiltShiftScale = 0.5;
  renderer.accessibility.bloomScale = 0.5;
  const uniforms = createPostUniforms(recordingThree().three);
  uniforms.dofTiltMaxBlurPx.value = 10;
  applyPostAccessibility(uniforms, renderer.accessibility);
  assertEquals(uniforms.dofTiltMaxBlurPx.value, 5);
});
