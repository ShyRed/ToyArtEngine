/**
 * WebGPURenderer creation: forceWebGL fallback, DPR cap from the Quality Preset, ResizeObserver.
 *
 * The renderer is created with `antialias: false` and no renderer tone mapping: the post pipeline
 * (M03 §8.1) owns MSAA (the scene pass's samples), Neutral tone mapping and the sRGB encode.
 *
 * - `"auto"`: WebGPU, and three.js falls back to WebGL2 by itself when WebGPU is unavailable. A
 *   WebGPU start that does not settle within {@link WEBGPU_INIT_TIMEOUT_MS} (a browser whose
 *   `requestAdapter()` or `requestDevice()` never answers, as headless Firefox without a GPU) is
 *   abandoned for a WebGL2 renderer on the same canvas.
 * - `"webgl2"`: `forceWebGL: true`.
 * - `"webgpu"`: never falls back; TAE2001 when WebGPU is unavailable or its start does not settle
 *   within {@link WEBGPU_INIT_TIMEOUT_MS}.
 *
 * @module
 */

import { getLogger, isToyArtError } from "@toyart/core";
import { renderErrors } from "../render_errors.ts";
import type { QualitySettings } from "../quality.ts";
import type { RendererPreference } from "../renderer.ts";
import { cappedPixelRatio, scaledPixelRatio } from "./resolution_scale.ts";
import type { PerspectiveCamera, ThreeModule, WebGPURenderer } from "./three_types.ts";

export { cappedPixelRatio } from "./resolution_scale.ts";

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
 * Longest wait for a WebGPU renderer's `init()`, ms (TUNED): a start normally takes well under a
 * second; past this the browser is taken to have no working WebGPU.
 */
export const WEBGPU_INIT_TIMEOUT_MS = 8000;

/** What {@link initWithin} resolves to when `init()` did not settle in time. */
const TIMED_OUT = Symbol("timed out");

/**
 * `renderer.init()` raced against `timeoutMs`. A timed-out init keeps running; its later
 * rejection (three cannot take a canvas that already has another context) is swallowed.
 */
async function initWithin(renderer: WebGPURenderer, timeoutMs: number): Promise<unknown> {
  const init = renderer.init();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs);
  });
  try {
    const outcome = await Promise.race([init, timeout]);
    if (outcome === TIMED_OUT) Promise.resolve(init).catch(() => {});
    return outcome;
  } finally {
    clearTimeout(timer);
  }
}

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

/** Creates and initializes the renderer on `canvas`. TAE2001 when no allowed backend works. */
export async function createRenderer(
  three: ThreeModule,
  canvas: HTMLCanvasElement,
  preference: RendererPreference,
  quality: QualitySettings,
  initTimeoutMs: number = WEBGPU_INIT_TIMEOUT_MS,
): Promise<CreatedRenderer> {
  if (preference === "webgpu") await assertWebGpuAvailable();

  let renderer: WebGPURenderer | undefined;
  try {
    renderer = new three.WebGPURenderer({
      canvas,
      antialias: false, // MSAA is the scene pass's samples (M03 §8.1)
      forceWebGL: preference === "webgl2",
      // M18 §5.3: kept only when the device has timestamp-query; `gpu_timing.ts` switches the
      // writes on while profiling or the Adaptive Quality step-up probe runs.
      trackTimestamp: true,
    });
    if (preference === "webgl2") await renderer.init();
    else if (await initWithin(renderer, initTimeoutMs) === TIMED_OUT) {
      const stalled = renderer;
      renderer = undefined;
      disposeRenderer(stalled);
      if (preference === "webgpu") {
        throw new Error(`WebGPU did not start within ${initTimeoutMs} ms`);
      }
      log.warn(`WebGPU did not start within ${initTimeoutMs} ms; using WebGL2`);
      return await createRenderer(three, canvas, "webgl2", quality);
    }
  } catch (cause) {
    if (renderer !== undefined) disposeRenderer(renderer);
    if (isToyArtError(cause, "TAE2001")) throw cause;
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
 * switch changes only at its swap (§8.5 step 6), times the resolution scale (M16 §17.4; since M18
 * the effective scale with dynamic resolution). `onResize` runs after every resize but the first.
 * Returns the function that stops observing.
 */
export function observeContainerSize(
  container: HTMLElement,
  renderer: WebGPURenderer,
  camera: PerspectiveCamera,
  pixelRatioCap: () => number,
  resolutionScale: () => number = () => 1,
  onResize?: () => void,
): () => void {
  let first = true;
  const resize = () => {
    const width = Math.max(1, Math.floor(container.clientWidth));
    const height = Math.max(1, Math.floor(container.clientHeight));
    renderer.setPixelRatio(scaledPixelRatio(pixelRatioCap(), resolutionScale()));
    // The canvas is sized by CSS (100% of the container); only the drawing buffer changes here.
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (!first) onResize?.(); // M18 §8.2: dynamic resolution restarts after a resize
    first = false;
  };
  resize();
  if (typeof ResizeObserver !== "function") return () => {};
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  return () => observer.disconnect();
}
