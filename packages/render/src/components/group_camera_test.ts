/**
 * `groupCamera` and `groupCameraTarget` (M20 §8.1): authored, persisted version 1 Components with
 * the contract defaults, registered by the render Plugin in headless Games.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createData, createSimulation } from "@toyart/core";
import { createRenderPlugin } from "../render_plugin.ts";
import { GroupCamera, GroupCameraTarget } from "./group_camera.ts";

Deno.test("groupCamera and groupCameraTarget have the contract defaults at version 1", () => {
  assertEquals(GroupCamera.version, 1);
  assertEquals(GroupCameraTarget.version, 1);
  assertEquals(createData(GroupCamera.fields), {
    minDistance: 0,
    maxDistance: 0,
    margin: 0.18,
    keepInFrame: "push",
    catchUpSeconds: 1,
    progress: { x: 0, y: 0, z: 0 },
  });
  assertEquals(createData(GroupCameraTarget.fields), { weight: 1 });
});

Deno.test("the headless render Plugin registers both Group Camera Components", () => {
  const { world } = createSimulation({ plugins: [createRenderPlugin({ mode: "headless" })] });
  const camera = world.spawn({ groupCamera: { margin: 0.25 } });
  const companion = world.spawn({ groupCameraTarget: { weight: 2 } });
  assertEquals(camera.groupCamera?.margin, 0.25);
  assertEquals(companion.groupCameraTarget?.weight, 2);
});
