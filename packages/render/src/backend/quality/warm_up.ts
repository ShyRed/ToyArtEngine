/**
 * The warm-up render of a Quality switch, a projection change, a prewarm and a deterministic
 * capture (M03 contract §8.5 step 5, §11.6 step 6): after the scene pass compiled, render the
 * pipeline once into a throwaway RGBA8 render target of the current drawing-buffer size with the
 * node frame advanced. This builds what compiling cannot reach (the pipeline quad, GTAO, bloom,
 * the blur levels, the edge pass), so nothing builds lazily in the first shown Frame.
 *
 * It renders {@link WARM_UP_RENDERS} times: three.js settles some graphs only over their first
 * renders (measured on three 0.187: the scene background's node graph materializes lazily built
 * function inputs during its first two builds and is re-keyed after each, and an RTT node re-sets
 * its quad material when its parent graph first builds), so a single render would leave one or
 * two rebuilds for the first shown Frames, outside the guard exemption.
 *
 * @module
 */

import { advanceNodeFrame } from "../frame_advance.ts";
import type { RenderTarget, ThreeModule, WebGPURenderer } from "../three_types.ts";

/** Off-screen renders per warm-up (see the module doc). */
export const WARM_UP_RENDERS = 3;

/** What the warm-up renders: the post pipeline's off-screen render. */
export interface WarmUpPipeline {
  renderTo(target: RenderTarget, width: number, height: number): void;
}

/** Renders `pipeline` off screen at the drawing-buffer size (target created and disposed). */
export function warmUpRender(
  three: Pick<ThreeModule, "RenderTarget" | "Vector2">,
  renderer: Pick<WebGPURenderer, "getDrawingBufferSize" | "_nodes">,
  pipeline: WarmUpPipeline,
): void {
  // A real Vector2: three's getDrawingBufferSize calls its set() and floor().
  const size = renderer.getDrawingBufferSize(new three.Vector2());
  const width = Math.max(1, Math.floor(size.x));
  const height = Math.max(1, Math.floor(size.y));
  const target = new three.RenderTarget(width, height);
  try {
    for (let render = 0; render < WARM_UP_RENDERS; render++) {
      advanceNodeFrame(renderer);
      pipeline.renderTo(target, width, height);
    }
  } finally {
    target.dispose();
  }
}
