/**
 * PNG encoding for captures (REN-27), three-free.
 *
 * @module
 */

import type { CapturedPixels } from "./renderer.ts";
import { renderErrors } from "./render_errors.ts";

function encodeFailure(reason: string): Error {
  return renderErrors.captureFailed({ stage: "encode", reason });
}

/**
 * PNG Blob from RGBA pixels (a CPU-backed OffscreenCanvas 2D + convertToBlob). Failure: TAE2005.
 */
export async function encodePng(pixels: CapturedPixels): Promise<Blob> {
  const { width, height, rgba } = pixels;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw encodeFailure(`invalid size ${width} x ${height}`);
  }
  if (rgba.length !== width * height * 4) {
    throw encodeFailure(
      `expected ${width * height * 4} RGBA bytes for ${width} x ${height}, got ${rgba.length}`,
    );
  }
  if (typeof OffscreenCanvas !== "function" || typeof ImageData !== "function") {
    throw encodeFailure("OffscreenCanvas is not available in this environment");
  }
  try {
    const canvas = new OffscreenCanvas(width, height);
    // A CPU-backed canvas: an accelerated one makes convertToBlob wait for the GPU process, which
    // took 1.5-5 s per 96 px thumbnail in SwiftShader while the editor rendered (main thread
    // blocked). The pixels are already on the CPU, so nothing is lost.
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) throw new Error("no 2D context");
    const clamped = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.length);
    context.putImageData(new ImageData(clamped, width, height), 0, 0);
    return await canvas.convertToBlob({ type: "image/png" });
  } catch (cause) {
    throw encodeFailure(cause instanceof Error ? cause.message : String(cause));
  }
}
