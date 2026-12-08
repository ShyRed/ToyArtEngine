/**
 * PERF-05 allocation gate for Animation LOD and far outlines (M18 §10, §19.2): 600 Frames of
 * `render.skinning` over 24 skinned toys at near, mid and far distances, on and off screen, with
 * a moving camera (strides, the frustum test, far-outline hide and show, pose sampling of the
 * slots picked) allocate nothing. Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { qualitySettings } from "../../quality.ts";
import { modelSyncSetup } from "../models/model_sync_kit.ts";
import { defaultAnimationLodSettings } from "./animation_lod.ts";

/** A Vec3 with double fields from the start (per-Frame writes of fractions allocate nothing). */
class Position {
  x = 0.5;
  y = 0.5;
  z = 0.5;
}

/** A perspective view-projection looking down −z from the origin (view = identity). */
function perspective(): Float64Array {
  const f = 1 / Math.tan(Math.PI / 6);
  const near = 0.1;
  const far = 1000;
  const zz = (far + near) / (near - far);
  const zw = (2 * far * near) / (near - far);
  return Float64Array.from([f, 0, 0, 0, 0, f, 0, 0, 0, 0, zz, -1, 0, 0, zw, 0]);
}

/** Camera z offsets per Frame: the far toys cross the 36 m / 40 m outline band both ways. */
const SWAY = new Float64Array([0.25, -6.5, -12.75, -6.5]);

Deno.test({
  name: "Animation LOD and far outlines over 24 skinned toys do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const graph = {
      id: "anim.toy",
      clipNames: ["idle", "walk"],
      morphNames: [],
      layerMasks: [null],
      layerAdditive: [false],
    };
    const setup = await modelSyncSetup(undefined, { "anim.toy": graph });
    const world = setup.simulation.world;
    for (let index = 0; index < 24; index++) {
      const distance = [5, 30, 45, 90][index % 4];
      const behind = index % 3 === 0 ? 1 : -1; // a third behind the camera (off screen)
      world.spawn({
        transform: { position: { x: (index % 5) - 2, y: 0, z: behind * distance } },
        model: { asset: "mesh.char-windup-toy" },
        animator: { graph: "anim.toy" },
        animatorPose: { poses: [{ clip: "walk", time: 0.25, weight: 1, layer: 0 }] },
        ...(index === 0 ? { readability: { role: "player" } } : {}),
      } as never);
    }
    const camera = new Position();
    camera.x = 0;
    camera.y = 0;
    camera.z = 0;
    const origin = new Position();
    origin.x = 0;
    origin.y = 0;
    origin.z = 0;
    setup.sync.skinning.attach({
      settings: defaultAnimationLodSettings(),
      quality: () => qualitySettings("high"),
      camera: () => camera,
      frustum: { viewProjection: perspective(), origin, valid: true },
    }, setup.sync.hulls);
    setup.run();
    await setup.settle();
    setup.run();
    let frame = 0;
    await assertNoAllocation({
      label: "render.skinning with Animation LOD and far outlines, 24 toys",
      warmUp: 300,
      iterations: 600,
      iteration: () => {
        frame++;
        camera.z = SWAY[frame % 4];
        setup.sync.sample(setup.frame);
      },
    });
  },
});
