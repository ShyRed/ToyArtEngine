/**
 * The debug draw pass (M03 contract §11.5): debug lines and labels live in their own scene and
 * are drawn after the post pipeline, straight onto the canvas, so no tone mapping, grade, fog,
 * outline or DoF touches them; captures include them only with `{ debug: true }`.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { StylePreset } from "@toyart/style";
import type { DebugDrawLayer } from "./debug_draw_three.ts";
import type {
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  ThreeModule,
  WebGPURenderer,
} from "./three_types.ts";

/** Draws the debug scene over the canvas when debug drawing is on. */
export function drawDebugPass(
  three: Pick<ThreeModule, "LinearSRGBColorSpace">,
  renderer: WebGPURenderer,
  world: World,
  layer: DebugDrawLayer,
  debugScene: Scene,
  camera: PerspectiveCamera | OrthographicCamera,
  debugPreset: () => Readonly<StylePreset>,
): void {
  const debugDraw = world.resource("debugDraw");
  if (!debugDraw.enabled) return; // the debug scene is drawn only while debug drawing is on
  // Dev-only path: debug colors resolve against the materialized preset (cached per version).
  const version = world.resource("style").version;
  layer.update(debugDraw, debugPreset(), version, world.resource("floatingOrigin").position);
  const autoClear = renderer.autoClear;
  const colorSpace = renderer.outputColorSpace;
  renderer.autoClear = false;
  // The working color space: no intermediate frame buffer, so the canvas is drawn over, not replaced.
  renderer.outputColorSpace = three.LinearSRGBColorSpace;
  try {
    renderer.render(debugScene, camera);
  } finally {
    renderer.autoClear = autoClear;
    renderer.outputColorSpace = colorSpace;
  }
}
