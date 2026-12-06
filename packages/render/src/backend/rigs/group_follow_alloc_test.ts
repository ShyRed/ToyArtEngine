/**
 * PERF-05 allocation gate for the Group Camera in render (M20 invariant 7): `GroupFollow.apply`
 * with two Players and a companion, smoothing every Frame (fallback framing), allocates nothing.
 * Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import {
  createSimulation,
  defineComponent,
  definePlugin,
  type EntityId,
  field,
  vec3,
  type World,
} from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { cameraStyleFromVector, createCameraStyleValues } from "../../camera/camera_params.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import { GroupFollow } from "./group_follow.ts";
import type { RigFrame } from "./rig_types.ts";

const PlayerInputStandIn = defineComponent("playerInput", {
  doc: "Test stand-in for the engine's playerInput.",
  fields: { slot: field.integer({ default: 0, min: 0, max: 3 }) },
});

Deno.test({
  name: "GroupFollow.apply does not allocate (two Players and a companion, smoothing)",
  ignore: !canMeasureAllocation,
  async fn() {
    const sim = createSimulation({
      plugins: [
        createStylePlugin({ style: "diorama" }),
        createRenderPlugin({ mode: "headless" }),
        definePlugin({ name: "test", components: [PlayerInputStandIn] }),
      ],
    });
    const world = sim.world;
    const camera = world.spawn({ transform: {}, camera: {}, groupCamera: {} });
    const spawn = (x: number, slot: number) =>
      world.spawn(
        { transform: { position: { x, y: 0, z: 0 } }, playerInput: { slot } } as Parameters<
          World["spawn"]
        >[0],
      );
    const a = spawn(-6, 0);
    spawn(30, 1);
    world.spawn({ transform: { position: { x: 2, y: 0, z: 3 } }, groupCameraTarget: {} });
    world.flush();
    const frame: RigFrame = {
      camera,
      followed: vec3.create(),
      followedId: null as EntityId | null,
      own: vec3.create(),
      cameraStyle: cameraStyleFromVector(
        world.resource("style").vector,
        createCameraStyleValues(),
      ),
      dt: 1 / 60,
      snap: false,
      aspect: 16 / 9,
      physics: undefined,
      bounds: undefined,
      groupDistance: 0,
    };
    const follow = new GroupFollow(world);
    const drawn = { slotOf: () => undefined };
    let step = 0;
    let applied = 0;
    await assertNoAllocation({
      label: "GroupFollow.apply (3 targets, fallback framing, damping)",
      warmUp: 2_000,
      iterations: 1_000,
      iteration: () => {
        a.transform!.position.x = (step++ & 63) - 40; // moves past the limit and back
        if (follow.apply(frame, "threeQuarter", drawn)) applied++;
      },
    });
    sim.dispose();
    if (applied === 0) throw new Error("the Group Camera applies");
  },
});
