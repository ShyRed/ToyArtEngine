/**
 * Fixed-size offscreen render, asynchronous readback and PNG encoding (REN-27).
 *
 * The capture renders the current scene once into a render target of the requested size with the
 * same camera (aspect taken from the size), through the renderer's normal output pass (Neutral
 * tone mapping, sRGB), then reads the pixels back asynchronously. `Renderer.capture()` passes them
 * to `encodePng`. Failures become TAE2005.
 *
 * @module
 */

import type { CapturedPixels } from "../renderer.ts";
import { renderErrors } from "../render_errors.ts";
import type {
  PerspectiveCamera,
  RenderTarget,
  Scene,
  ThreeModule,
  WebGPURenderer,
} from "./three_types.ts";

/** Largest capture side in pixels (a typical GPU texture limit). */
const MAX_CAPTURE_SIDE = 8192;

/** What a capture needs from the backend. */
export interface CaptureContext {
  readonly three: ThreeModule;
  readonly renderer: WebGPURenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** WebGL reads rows bottom-up; WebGPU top-down. */
  readonly backend: "webgpu" | "webgl2";
}

function failed(stage: "render" | "readback", cause: unknown): Error {
  return renderErrors.captureFailed({
    stage,
    reason: cause instanceof Error ? cause.message : String(cause),
  });
}

/** Renders the scene at `width` × `height` and returns RGBA8 pixels, top row first. */
export async function capturePixels(
  context: CaptureContext,
  width: number,
  height: number,
): Promise<CapturedPixels> {
  if (
    !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
    width > MAX_CAPTURE_SIDE || height > MAX_CAPTURE_SIDE
  ) {
    throw failed("render", `invalid capture size ${width} x ${height}`);
  }
  const { three, renderer, scene, camera } = context;
  let target: RenderTarget;
  try {
    target = new three.RenderTarget(width, height);
  } catch (cause) {
    throw failed("render", cause);
  }
  try {
    const aspect = camera.aspect;
    try {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      // With an output render target (and no plain render target) the renderer applies tone
      // mapping and the output color space exactly as it does for the canvas, at pixel ratio 1.
      renderer.setRenderTarget(null);
      renderer.setOutputRenderTarget(target);
      renderer.render(scene, camera);
    } catch (cause) {
      throw failed("render", cause);
    } finally {
      // render() leaves the output target bound as the render target; the canvas needs null.
      renderer.setRenderTarget(null);
      renderer.setOutputRenderTarget(null);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }

    let data: ArrayBufferView;
    try {
      data = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height);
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
  } finally {
    target.dispose();
  }
}
