/**
 * Capture through the post pipeline (REN-27, QA-04; M03 contract §11.6, invariant U9): renders
 * the same `RenderPipeline` as `render.draw`, at the requested size, and reads it back.
 *
 * 1. Await a running Quality switch. Deterministic: then settle the scene, so the compile and the
 *    warm-up of step 6 already see every model slot and Texture Bake the final render draws.
 * 5. Swap in the capture canvas target of exactly `width × height` (pixel ratio 1), so every pass
 *    node sizes itself to the capture; set the camera aspect.
 * 6. Deterministic: open the guard exemption, compile through the scene pass and render the
 *    warm-up (skipped when the previous deterministic capture rendered this pipeline at this size
 *    and nothing was built since), close the exemption. The compile is the capture's own step, not
 *    `scene-compiles` Work Queue work (`queueWork: false`, M24 §3.4 note (CI)): a measurement that
 *    captures awaits it itself, so it never counts as work landing during the measurement.
 * 2–4. Prepare the Frame state: deterministic uses alpha 1 and snaps every rig spring and the DoF
 *    focus (the backend saves the rig state and restores it in step 9); otherwise the current
 *    Frame's state is used. (Run after the asynchronous step 6, so no Frame can interleave.)
 * 7. Advance the node frame so FRAME-updated passes render again.
 * 8. Render the pipeline into an RGBA8 render target (sRGB-encoded output); debug draw only with
 *    `debug: true`.
 * 9. Restore the canvas target, camera aspect and rig state, then read back asynchronously and flip
 *    rows on WebGL2. The canvas keeps its last Frame until the readback is done.
 *
 * The backend skips its regular Frame work while a capture is in flight, and a capture does not
 * count as a Frame. Failures become TAE2005.
 *
 * Why the draw stays held during the readback: on WebGL2 three polls the readback's GPU fence
 * once per animation frame, and every scene Frame drawn meanwhile is queued in front of the next
 * poll. On a software rasterizer (SwiftShader) each such Frame takes seconds, so one 640 × 360
 * capture took about a minute; held, the readback waits for the capture alone (the same reason
 * `BakeRunner.draining` holds the draw). On a GPU the readback takes about one Frame.
 *
 * @module
 */

import type { CapturedPixels } from "../renderer.ts";
import { renderErrors } from "../render_errors.ts";
import type { CaptureTargets } from "./capture_target.ts";
import { advanceNodeFrame } from "./frame_advance.ts";
import type { SceneCompileOptions } from "./post/scene_compile_lock.ts";
import { warmUpRender } from "./quality/warm_up.ts";
import type { RenderCountersApi } from "./seams.ts";
import type { RenderTarget, ThreeModule, WebGPURenderer } from "./three_types.ts";

/** Largest capture side in pixels (a typical GPU texture limit). */
const MAX_CAPTURE_SIDE = 8192;

/** Step 6's compile is the capture's own step, not Work Queue work (see the module doc). */
const CAPTURE_COMPILE: SceneCompileOptions = /* @__PURE__ */ Object.freeze({ queueWork: false });

/** The pipeline as a capture uses it. */
export interface CapturePipeline {
  /** Step 6's compile; the capture passes `queueWork: false` (see the module doc). */
  compile(options?: SceneCompileOptions): Promise<void>;
  renderTo(target: RenderTarget, width: number, height: number): void;
}

/** What a capture needs from the backend. */
export interface CaptureContext {
  readonly three: Pick<ThreeModule, "RenderTarget" | "Vector2">;
  readonly renderer: Pick<
    WebGPURenderer,
    | "getCanvasTarget"
    | "setCanvasTarget"
    | "setRenderTarget"
    | "readRenderTargetPixelsAsync"
    | "getDrawingBufferSize"
    | "_nodes"
    | "autoClear"
  >;
  /** WebGL reads rows bottom-up; WebGPU top-down. */
  readonly backend: "webgpu" | "webgl2";
  readonly targets: CaptureTargets;
  readonly counters: Pick<
    RenderCountersApi,
    "beginQualitySwitch" | "endQualitySwitch" | "nodeBuilds" | "pipelinesCreated"
  >;
  /** The pipeline in use (read after any Quality switch settled). */
  pipeline(): CapturePipeline;
  /** Step 1: resolves when no Quality switch is pending or running. */
  waitForQualitySwitch(): Promise<void>;
  /**
   * Step 1, deterministic only (after the Quality switch): builds the model slots whose asset
   * became ready since the last Frame (a Toy Figure generated while the Tick is paused), gives
   * every drawn Impostor species its atlas, then resolves when every Texture Bake the scene
   * requested is resident (M21 §11.2, §13, §16).
   */
  settleScene(): Promise<void>;
  /** Marks the capture in flight (the backend skips regular Frame work meanwhile). */
  setCapturing(capturing: boolean): void;
  /**
   * Step 9: keeps the canvas's last Frame (no scene draw) until the returned release runs; held
   * during the readback (see the module doc). Regular Frame work other than the draw goes on.
   */
  holdDraws(): () => void;
  /**
   * Steps 2–4 for a `width / height` view; returns the function that restores the camera aspect
   * and the rig state (step 9).
   */
  prepareFrame(deterministic: boolean, width: number, height: number): () => void;
  /** Step 8, `debug: true`: draws the debug layer into the bound target after the pipeline. */
  renderDebug(): void;
}

/** Options of one capture (sizes already defaulted). */
export interface PipelineCaptureOptions {
  readonly width: number;
  readonly height: number;
  readonly debug: boolean;
  readonly deterministic: boolean;
}

function failed(stage: "render" | "readback", cause: unknown): Error {
  return renderErrors.captureFailed({
    stage,
    reason: cause instanceof Error ? cause.message : String(cause),
  });
}

/** Renders the pipeline at the requested size and returns RGBA8 pixels, top row first. */
export async function capturePipelinePixels(
  context: CaptureContext,
  options: PipelineCaptureOptions,
): Promise<CapturedPixels> {
  const { width, height } = options;
  if (
    !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
    width > MAX_CAPTURE_SIDE || height > MAX_CAPTURE_SIDE
  ) {
    throw failed("render", `invalid capture size ${width} x ${height}`);
  }
  await context.waitForQualitySwitch(); // step 1
  if (options.deterministic) await context.settleScene();
  const { renderer, three } = context;
  const pipeline = context.pipeline();
  const canvasTarget = renderer.getCanvasTarget();
  let target: RenderTarget;
  try {
    target = new three.RenderTarget(width, height);
  } catch (cause) {
    throw failed("render", cause);
  }
  let restoreFrame: (() => void) | null = null;
  context.setCapturing(true);
  try {
    renderer.setCanvasTarget(context.targets.get(width, height)); // step 5
    if (options.deterministic) await warmUp(context, pipeline, width, height); // step 6
    restoreFrame = context.prepareFrame(options.deterministic, width, height); // steps 2–4
    advanceNodeFrame(renderer); // step 7
    pipeline.renderTo(target, width, height); // step 8
    if (options.deterministic) {
      context.targets.markWarm(pipeline, width, height, buildCount(context));
    }
    if (options.debug) {
      renderer.setRenderTarget(target);
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      try {
        context.renderDebug();
      } finally {
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(null);
      }
    }
  } catch (cause) {
    target.dispose();
    throw failed("render", cause);
  } finally {
    renderer.setCanvasTarget(canvasTarget); // step 9
    restoreFrame?.();
    context.setCapturing(false);
  }
  const releaseDraws = context.holdDraws(); // synchronous after the finally: no Frame interleaves
  try {
    return await readPixels(context, target, width, height);
  } finally {
    releaseDraws();
    target.dispose();
  }
}

/** Node builds plus pipelines created so far. */
function buildCount(context: CaptureContext): number {
  return context.counters.nodeBuilds + context.counters.pipelinesCreated;
}

/**
 * Step 6: compile through the scene pass and render the warm-up at the capture size. The warm-up
 * renders are skipped when the previous deterministic capture already rendered this pipeline at
 * this size and nothing was built since (the compile included): its graphs are settled, so the
 * renders would draw the same Frame again (`CaptureTargets.isWarm`). On SwiftShader that saves
 * three full renders of the second capture of a visual case.
 */
async function warmUp(
  context: CaptureContext,
  pipeline: CapturePipeline,
  width: number,
  height: number,
): Promise<void> {
  context.counters.beginQualitySwitch();
  try {
    await pipeline.compile(CAPTURE_COMPILE);
    if (!context.targets.isWarm(pipeline, width, height, buildCount(context))) {
      warmUpRender(context.three, context.renderer, pipeline);
    }
  } finally {
    context.counters.endQualitySwitch();
  }
}

/** Step 9: asynchronous readback, rows flipped on WebGL2. */
async function readPixels(
  context: CaptureContext,
  target: RenderTarget,
  width: number,
  height: number,
): Promise<CapturedPixels> {
  let data: ArrayBufferView;
  try {
    data = await context.renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height);
  } catch (cause) {
    throw failed("readback", cause);
  }
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (bytes.length !== width * height * 4) {
    throw failed("readback", `expected ${width * height * 4} bytes, got ${bytes.length}`);
  }
  const rgba = new Uint8Array(bytes.length);
  const rowBytes = width * 4;
  for (let row = 0; row < height; row++) {
    const sourceRow = context.backend === "webgl2" ? height - 1 - row : row;
    rgba.set(bytes.subarray(sourceRow * rowBytes, (sourceRow + 1) * rowBytes), row * rowBytes);
  }
  return { width, height, rgba };
}
