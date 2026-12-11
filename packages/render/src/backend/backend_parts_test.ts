/**
 * The backend parts' view camera (M23 §6.2): Open World ring decor is measured from the camera
 * the view is drawn from, the editor's View Override while it is set, else the Camera Rig.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import { drawnViewCamera } from "./backend_parts.ts";

Deno.test("drawnViewCamera: the View Override's position while set, else the rig's", () => {
  const rig = { x: 0, y: 10, z: 0 };
  assertStrictEquals(drawnViewCamera(rig)(), rig, "no editor: the rig");
  let override: Vec3 | null = null;
  const camera = drawnViewCamera(rig, (position) => override ?? position);
  assertStrictEquals(camera(), rig);
  override = { x: 900, y: 30, z: -400 };
  assertEquals(camera(), { x: 900, y: 30, z: -400 }, "the editor's camera far from the rig");
  rig.x = 5; // the rig's live position is read on every call
  override = null;
  assertEquals(camera().x, 5);
});
