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
 * Since M21 (§9.1) also the Level warm-up ({@link runLevelWarmUp}): after a Level load, the
 * renderer-side bakes, the Level's shadow mode and environment, the compile, {@link WARM_UP_FRAMES}
 * hidden Frames with frustum culling off, one Frame to the canvas, a wait for the GPU to finish
 * them, the pipeline count and the budget check (TAE2023).
 *
 * Since M23 (§8.2, §8.3) the warm-up no longer bakes the Impostor species the Generation Cache
 * missed (they bake after the first playable Frame under the shared bake budget), and it times
 * the compile, the hidden Frames and the present for the load report ({@link LevelWarmUpTimings}).
 * On WebGPU the hidden Frames first render once with their new pipelines built in parallel
 * (`async_pipelines.ts`), so step 5 and the present no longer wait for the GPU process to compile
 * them one after another.
 *
 * @module
 */

import { type LevelWarmUpTimings, WARM_UP_FRAMES } from "../../pipeline_warm_up.ts";
import { advanceNodeFrame } from "../frame_advance.ts";
import type { RenderTarget, ThreeModule, WebGPURenderer } from "../three_types.ts";

/** Off-screen renders per warm-up (see the module doc). */
export const WARM_UP_RENDERS = 3;

/** What the warm-up renders: the post pipeline's off-screen render. */
export interface WarmUpPipeline {
  renderTo(target: RenderTarget, width: number, height: number): void;
}

/**
 * What the Level warm-up (REN-41; M21 contract §9.1 steps 2–6) drives in the backend. Every step
 * is a member, so the order is tested without a GPU (`warm_up_test.ts`).
 */
export interface LevelWarmUpHost {
  /** Opens and closes the recompile-guard exemption (steps 3–5). */
  beginExemption(): void;
  endExemption(): void;
  /**
   * Step 2 (renderer side): the Texture Bake and Impostor cache hits are resident (since M23
   * §8.2 the misses of both bake after the first playable Frame).
   */
  visualsIdle(): Promise<void>;
  /** Step 3: the shadow mode for the Level's rig class and an environment regeneration. */
  prepareLevel(): void;
  /** Step 4: `scenePass.compileAsync(renderer)`. */
  compile(): Promise<void>;
  /** False when a Quality switch replaced the pipeline while it compiled (step 5 is skipped). */
  current(): boolean;
  /** Turns frustum culling off for every drawn object; returns the restore function. */
  disableFrustumCulling(): () => void;
  /**
   * Since M23 (§8.3), before step 5: renders the hidden Frames once with every new render pipeline
   * created asynchronously (`createRenderPipelineAsync`, compiled in parallel by the GPU process;
   * draws without a ready pipeline are skipped) and returns, without waiting, a promise that
   * resolves when those pipelines are compiled. Called only when {@link buildsPipelinesAsync}.
   */
  prebuildHiddenFrames(frames: number): Promise<void>;
  /** False when {@link prebuildHiddenFrames} cannot build asynchronously (WebGL2): it is skipped. */
  buildsPipelinesAsync(): boolean;
  /** Step 5: {@link WARM_UP_FRAMES} hidden Frames through the post graph and shadow passes. */
  renderHiddenFrames(frames: number): void;
  /**
   * After step 5, inside the exemption: one Frame to the canvas as play draws it (culling on, no
   * warm-up draws). The canvas format is not the hidden Frames' RGBA8 target's, so the output
   * passes build their canvas variants here rather than in the first Frame of play.
   */
  presentFrame(): void;
  /**
   * After step 5 (PERF-03): resolves when the GPU has finished the work submitted so far, so a
   * pipeline still created synchronously (the present's canvas variants; on WebGL2 every hidden
   * Frame pipeline) is compiled before the Level is playable instead of freezing its first shown
   * Frames. Resolves at once without a WebGPU device; never rejects.
   */
  gpuIdle(): Promise<void>;
  /** Step 6: the live pipeline count (`renderer.stats.pipelines`). */
  pipelines(): number;
  /** Step 6: `pipelinesSinceWarmUp` starts over. */
  markWarmedUp(): void;
  /** Step 6: TAE2023 when `pipelines` exceeds the Quality's budget (once per Level and Quality). */
  checkBudget(pipelines: number): void;
  /** Since M23 (§8.3): wall clock for the warm-up split, ms. */
  now(): number;
}

/** What {@link runLevelWarmUp} measured: the pipeline count and the split of its time. */
export interface LevelWarmUpResult extends LevelWarmUpTimings {
  /** The live pipeline count after the warm-up (step 6). */
  readonly pipelines: number;
}

/**
 * Runs the Level warm-up: the renderer-side cache answers, then (inside the guard exemption) the
 * Level's shadow mode and environment, the scene pass compile, the parallel pipeline pass (WebGPU,
 * §8.3), the hidden Frames with frustum culling off and the presented Frame; then records the pipeline count and checks the budget.
 * Returns the pipeline count and the time of the compile, the hidden Frames and the present
 * (with the GPU idle wait), M23 §8.3.
 *
 * - Implementation note (stream I): the hidden Frames render at the drawing-buffer size, not into
 *   a 64 × 64 target as §9.1 step 5 says: three 0.187 builds a post pass's quad once per target
 *   size, so a 64 × 64 warm-up would leave the play-size variants to compile in the first Frames.
 */
export async function runLevelWarmUp(host: LevelWarmUpHost): Promise<LevelWarmUpResult> {
  await host.visualsIdle();
  let compileMs = 0, hiddenFramesMs = 0, presentMs = 0;
  host.beginExemption();
  try {
    host.prepareLevel();
    const compileStarted = host.now();
    await host.compile();
    compileMs = host.now() - compileStarted;
    const framesStarted = host.now();
    // §8.3: the hidden Frames' pipelines first compile in parallel; step 5 then finds them ready
    // (one sweep Frame instead of three measured no faster, so step 5 stays as it was).
    if (host.current()) await prebuildHiddenFrames(host);
    if (host.current()) {
      const restore = host.disableFrustumCulling();
      try {
        host.renderHiddenFrames(WARM_UP_FRAMES);
      } finally {
        restore();
      }
      const presentStarted = host.now();
      hiddenFramesMs = presentStarted - framesStarted;
      host.presentFrame();
      presentMs = host.now() - presentStarted;
    }
  } finally {
    host.endExemption();
  }
  const idleStarted = host.now();
  await host.gpuIdle();
  presentMs += host.now() - idleStarted;
  const pipelines = host.pipelines();
  host.markWarmedUp();
  host.checkBudget(pipelines);
  return { pipelines, compileMs, hiddenFramesMs, presentMs };
}

/**
 * The parallel pipeline pass before step 5 (§8.3), skipped without asynchronous pipelines
 * (WebGL2): culling is off only while the hidden Frames render, not while their pipelines compile
 * (the Game's own Frames go on meanwhile).
 */
async function prebuildHiddenFrames(host: LevelWarmUpHost): Promise<void> {
  if (!host.buildsPipelinesAsync()) return;
  const restore = host.disableFrustumCulling();
  let compiled: Promise<void>;
  try {
    compiled = host.prebuildHiddenFrames(WARM_UP_FRAMES);
  } finally {
    restore();
  }
  await compiled;
}

/** Turns `frustumCulled` off on every object under `root`; the returned function restores it. */
export function disableFrustumCulling(root: TraversableObject): () => void {
  const culled: TraversableObject[] = [];
  root.traverse((object) => {
    if (object.frustumCulled === true) {
      object.frustumCulled = false;
      culled.push(object);
    }
  });
  return () => {
    for (const object of culled) object.frustumCulled = true;
  };
}

/** The scene graph members {@link disableFrustumCulling} uses. */
export interface TraversableObject {
  frustumCulled?: boolean;
  traverse(callback: (object: TraversableObject) => void): void;
}

/** Renders `pipeline` off screen at the drawing-buffer size (target created and disposed). */
export function warmUpRender(
  three: Pick<ThreeModule, "RenderTarget" | "Vector2">,
  renderer: Pick<WebGPURenderer, "getDrawingBufferSize" | "_nodes">,
  pipeline: WarmUpPipeline,
  renders: number = WARM_UP_RENDERS,
): void {
  // A real Vector2: three's getDrawingBufferSize calls its set() and floor().
  const size = renderer.getDrawingBufferSize(new three.Vector2());
  const width = Math.max(1, Math.floor(size.x));
  const height = Math.max(1, Math.floor(size.y));
  const target = new three.RenderTarget(width, height);
  try {
    for (let render = 0; render < renders; render++) {
      advanceNodeFrame(renderer);
      pipeline.renderTo(target, width, height);
    }
  } finally {
    target.dispose();
  }
}
