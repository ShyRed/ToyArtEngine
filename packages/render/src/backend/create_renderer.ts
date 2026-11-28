/**
 * WebGPURenderer creation: forceWebGL fallback, DPR cap from the Quality Preset, ResizeObserver.
 *
 * The renderer is created with `antialias: false` and no renderer tone mapping: the post pipeline
 * (M03 §8.1) owns MSAA (the scene pass's samples), Neutral tone mapping and the sRGB encode.
 *
 * - `"auto"`: WebGPU, and three.js falls back to WebGL2 by itself when WebGPU is unavailable.
 * - `"webgl2"`: `forceWebGL: true`.
 * - `"webgpu"`: never falls back; TAE2001 when WebGPU is unavailable.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { renderErrors } from "../render_errors.ts";
import type { QualitySettings } from "../quality.ts";
import type { RendererPreference } from "../renderer.ts";
import type { PerspectiveCamera, ThreeModule, WebGPURenderer } from "./three_types.ts";

/** A ready renderer and the backend three.js picked. */
export interface CreatedRenderer {
  readonly renderer: WebGPURenderer;
  readonly backend: "webgpu" | "webgl2";
}

interface NavigatorWithGpu {
  readonly gpu?: { requestAdapter(): Promise<unknown> };
}

const log = getLogger("render");

/**
 * Dispose a renderer without awaiting it. three.js's `dispose()` is async and rejects after a failed
 * `init()`; the rejection (and a synchronous throw) is logged at debug level instead of surfacing
 * as an unhandled rejection next to the TAE2001 that explains the failure.
 */
export function disposeRenderer(renderer: WebGPURenderer): void {
  const logFailure = (cause: unknown) =>
    log.debug("renderer.dispose() failed", {
      cause: cause instanceof Error ? cause.message : String(cause),
    });
  try {
    Promise.resolve(renderer.dispose()).catch(logFailure);
  } catch (cause) {
    logFailure(cause);
  }
}

/**
 * Log TAE2006 when the GPU goes away after a successful start: the WebGPU device's `lost` promise
 * (except when the device was destroyed on purpose by `dispose()`) or the canvas's
 * `webglcontextlost` event. Returns the function that stops watching (call it before disposing).
 */
export function watchRendererLoss(
  renderer: WebGPURenderer,
  canvas: Pick<HTMLCanvasElement, "addEventListener" | "removeEventListener">,
  backend: "webgpu" | "webgl2",
): () => void {
  let watching = true;
  const report = (reason: string) => {
    if (watching) log.error(renderErrors.rendererLost({ backend, reason }));
  };
  const lost = renderer.backend.device?.lost;
  if (typeof lost?.then === "function") {
    lost.then((info) => {
      if (info.reason !== "destroyed") report(info.message || info.reason || "unknown reason");
    });
  }
  const onContextLost = (event: Event) => {
    event.preventDefault(); // allows a later webglcontextrestored
    report("webglcontextlost");
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  return () => {
    watching = false;
    canvas.removeEventListener("webglcontextlost", onContextLost);
  };
}

function noBackend(requested: RendererPreference, reason: string): Error {
  return renderErrors.noRendererBackend({ requested, reason });
}

async function assertWebGpuAvailable(): Promise<void> {
  const gpu = (globalThis.navigator as NavigatorWithGpu | undefined)?.gpu;
  if (gpu === undefined) throw noBackend("webgpu", "navigator.gpu is missing");
  let adapter: unknown = null;
  try {
    adapter = await gpu.requestAdapter();
  } catch (cause) {
    throw noBackend("webgpu", `requestAdapter() failed: ${String(cause)}`);
  }
  if (adapter === null || adapter === undefined) {
    throw noBackend("webgpu", "requestAdapter() returned no adapter");
  }
}

/** The device pixel ratio, capped by the Quality Preset. */
export function cappedPixelRatio(cap: number): number {
  const ratio = globalThis.devicePixelRatio;
  return Math.min(typeof ratio === "number" && ratio > 0 ? ratio : 1, cap);
}

/** Creates and initializes the renderer on `canvas`. TAE2001 when no allowed backend works. */
export async function createRenderer(
  three: ThreeModule,
  canvas: HTMLCanvasElement,
  preference: RendererPreference,
  quality: QualitySettings,
): Promise<CreatedRenderer> {
  if (preference === "webgpu") await assertWebGpuAvailable();

  let renderer: WebGPURenderer | undefined;
  try {
    renderer = new three.WebGPURenderer({
      canvas,
      antialias: false, // MSAA is the scene pass's samples (M03 §8.1)
      forceWebGL: preference === "webgl2",
    });
    await renderer.init();
  } catch (cause) {
    if (renderer !== undefined) disposeRenderer(renderer);
    throw noBackend(preference, cause instanceof Error ? cause.message : String(cause));
  }

  const backend = renderer.backend.isWebGPUBackend === true ? "webgpu" : "webgl2";
  if (preference === "webgpu" && backend !== "webgpu") {
    disposeRenderer(renderer);
    throw noBackend(preference, "three.js fell back to WebGL2");
  }

  // principles.md §4: Neutral tone mapping at exposure 1.0, applied manually in the post graph
  // (stage 5) before its own sRGB encode (stage 6), so the renderer itself does neither.
  renderer.toneMapping = three.NoToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = three.SRGBColorSpace;
  renderer.shadowMap.enabled = quality.shadowMapSize > 0;
  renderer.shadowMap.type = three.PCFShadowMap;
  renderer.setPixelRatio(cappedPixelRatio(quality.pixelRatioCap));
  return { renderer, backend };
}

/**
 * Keeps the drawing buffer and the camera aspect in sync with the container's size. The pixel ratio
 * cap is read at every resize: the cap of the Quality Preset shown on the canvas, which a Quality
 * switch changes only at its swap (§8.5 step 6). Returns the function that stops observing.
 */
export function observeContainerSize(
  container: HTMLElement,
  renderer: WebGPURenderer,
  camera: PerspectiveCamera,
  pixelRatioCap: () => number,
): () => void {
  const resize = () => {
    const width = Math.max(1, Math.floor(container.clientWidth));
    const height = Math.max(1, Math.floor(container.clientHeight));
    renderer.setPixelRatio(cappedPixelRatio(pixelRatioCap()));
    // The canvas is sized by CSS (100% of the container); only the drawing buffer changes here.
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();
  if (typeof ResizeObserver !== "function") return () => {};
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  return () => observer.disconnect();
}
