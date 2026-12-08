/**
 * The asynchronous part of the Capability Report (CORE-17; M18 contract §6): the WebGPU adapter
 * query (`webgpu`, `timestampQuery`) and what the started renderer uses (`backend`, `webgl2`).
 * `start()` awaits {@link probeGpu} while the renderer starts and merges both with
 * {@link completeCapabilities} before the first Frame.
 *
 * Internal module.
 *
 * @module
 */

import type { PlatformCapabilities } from "./platform_service.ts";

/** The WebGPU part of the report. */
export interface GpuProbe {
  /** An adapter was obtained. */
  readonly webgpu: boolean;
  /** The adapter offers `timestamp-query` (three requests every optional feature it offers). */
  readonly timestampQuery: boolean;
}

/** The globals the GPU probe reads (a test seam; `globalThis` in browsers). */
export interface GpuEnvironment {
  readonly navigator?: {
    readonly gpu?: {
      requestAdapter(): Promise<{ readonly features?: { has(name: string): boolean } } | null>;
    };
  };
  readonly WebGL2RenderingContext?: unknown;
}

/** How long the adapter query may take before the report says "no WebGPU", ms (TUNED). */
export const GPU_PROBE_TIMEOUT_MS = 2000;

const NO_GPU: GpuProbe = { webgpu: false, timestampQuery: false };

/** Requests a WebGPU adapter (never throws; no WebGPU, a refusal or a timeout report false). */
export async function probeGpu(
  env: GpuEnvironment,
  timeoutMs = GPU_PROBE_TIMEOUT_MS,
): Promise<GpuProbe> {
  const gpu = env.navigator?.gpu;
  if (gpu === undefined || typeof gpu.requestAdapter !== "function") return NO_GPU;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const adapter = await Promise.race([gpu.requestAdapter(), timeout]);
    if (adapter === null || adapter === undefined) return NO_GPU;
    return { webgpu: true, timestampQuery: adapter.features?.has("timestamp-query") === true };
  } catch {
    return NO_GPU;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The full report: the synchronous part, the GPU probe and the renderer's backend. `webgl2` is
 * true when the renderer uses it or the browser has the WebGL2 API; `timestampQuery` needs the
 * WebGPU backend.
 */
export function completeCapabilities(
  base: PlatformCapabilities,
  probe: GpuProbe,
  backend: PlatformCapabilities["backend"],
  env: GpuEnvironment,
): PlatformCapabilities {
  return {
    ...base,
    webgpu: probe.webgpu || backend === "webgpu",
    webgl2: backend === "webgl2" || typeof env.WebGL2RenderingContext === "function",
    backend,
    timestampQuery: backend === "webgpu" && probe.timestampQuery,
  };
}
