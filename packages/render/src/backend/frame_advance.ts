/**
 * Advances the node frame before an extra render in the same browser frame (M03 contract §11.6
 * step 7, §8.5 step 5). three.js `PassNode`, `GTAONode`, `BloomNode` and `GaussianBlurNode` are
 * FRAME-updated: they re-render only when `nodeFrame.frameId` changes, which normally happens once
 * per animation frame. A capture or a warm-up render right after a regular Frame would otherwise
 * reuse the stale pass textures (VERIFIED, §0.1).
 *
 * `renderer._nodes.nodeFrame` is private, pinned to three 0.187 and covered by the GPU test.
 *
 * @module
 */

import type { NodeFrame } from "./three_types_post.ts";

/** The renderer member this file touches. */
export interface FrameAdvanceTarget {
  readonly _nodes: { readonly nodeFrame: NodeFrame };
}

/** Advances the node frame once, so FRAME-updated passes render again. */
export function advanceNodeFrame(renderer: FrameAdvanceTarget): void {
  renderer._nodes.nodeFrame.update();
}
