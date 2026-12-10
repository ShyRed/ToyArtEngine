/**
 * The portrait framing (M22 §15.2): the camera faces the figure's front from slightly above, at a
 * distance that frames the head and shoulders, and turns with the figure.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  PORTRAIT_FOV_DEG,
  PORTRAIT_FRAME_HEAD_RADII,
  PORTRAIT_PITCH_DEG,
  portraitView,
} from "./portrait_view.ts";

Deno.test("a portrait looks at an unturned figure's face from +Z, slightly above", () => {
  const view = portraitView({ x: 1, y: 2, z: 3 }, 0.2);
  assertEquals(view.projection, "perspective");
  assertEquals(view.yawDeg, 0);
  assertEquals(view.pitchDeg, PORTRAIT_PITCH_DEG);
  assertEquals(view.fovDeg, PORTRAIT_FOV_DEG);
  assertAlmostEquals(view.position.x, 1, 1e-9);
  assert(view.position.z > 3, "in front of the face (+Z)");
  assert(view.position.y > 2 - 0.2, "above the frame centre");
  const distance = Math.hypot(view.position.x - 1, view.position.z - 3);
  const framed = 2 * distance * Math.tan((PORTRAIT_FOV_DEG * Math.PI) / 360);
  assert(framed >= 0.2 * PORTRAIT_FRAME_HEAD_RADII * 0.95, `frames head and shoulders: ${framed}`);
  assert(view.near < distance && view.far > distance);
});

Deno.test("a portrait turns with the figure", () => {
  const view = portraitView({ x: 0, y: 1, z: 0 }, 0.25, 90);
  assertEquals(view.yawDeg, 90);
  assert(view.position.x > 0.5, "a figure turned 90° faces +X");
  assertAlmostEquals(view.position.z, 0, 1e-9);
});
