/**
 * `renderer.adapter` (M03 contract §8.3): the adapter class that, with the backend and the OS,
 * forms the QA-04 baseline key. "swiftshader" when the WebGL2 `UNMASKED_RENDERER_WEBGL` string
 * (WEBGL_debug_renderer_info) or the WebGPU adapter info (vendor, architecture, description)
 * names a software rasterizer: SwiftShader, or Mesa's llvmpipe, lavapipe or softpipe
 * (case-insensitive; M24 §7.4, the `renderer: llvmpipe` trial); "gpu" when something is reported
 * and does not, and "unknown" when nothing is reported. Read once after start().
 *
 * @module
 */

/** The adapter class of a renderer. */
export type AdapterClass = "swiftshader" | "gpu" | "unknown";

/**
 * The software rasterizers classified as "swiftshader": they render on the CPU like SwiftShader,
 * so they share its Texture Bake cap and load allowances, and the llvmpipe trial compares
 * against the SwiftShader baselines (M24 §7.4).
 */
const SOFTWARE_RASTERIZER = /swiftshader|llvmpipe|lavapipe|softpipe/i;

/** Classifies the reported adapter strings (empty and missing strings count as unreported). */
export function classifyAdapter(reported: readonly (string | null | undefined)[]): AdapterClass {
  let any = false;
  for (const text of reported) {
    if (typeof text !== "string" || text.trim() === "") continue;
    if (SOFTWARE_RASTERIZER.test(text)) return "swiftshader";
    any = true;
  }
  return any ? "gpu" : "unknown";
}

/** The WebGPU adapter info fields the classification reads. */
interface GpuAdapterInfoLike {
  readonly vendor?: string;
  readonly architecture?: string;
  readonly description?: string;
  readonly device?: string;
}

/** The members of three's backends this file reads (WebGPU device, WebGL2 context). */
export interface AdapterSource {
  readonly backend: {
    readonly device?: { readonly adapterInfo?: GpuAdapterInfoLike } | null;
    readonly gl?: {
      getExtension(name: string): { readonly UNMASKED_RENDERER_WEBGL: number } | null;
      getParameter(parameter: number): unknown;
    } | null;
  };
}

interface NavigatorGpuLike {
  readonly gpu?: { requestAdapter(): Promise<{ readonly info?: GpuAdapterInfoLike } | null> };
}

/** Reads and classifies the adapter of a started renderer. Never throws. */
export async function readAdapterClass(
  renderer: AdapterSource,
  backend: "webgpu" | "webgl2",
): Promise<AdapterClass> {
  try {
    if (backend === "webgl2") {
      const gl = renderer.backend.gl;
      const extension = gl?.getExtension("WEBGL_debug_renderer_info") ?? null;
      const name = extension === null
        ? undefined
        : gl?.getParameter(extension.UNMASKED_RENDERER_WEBGL);
      return classifyAdapter([typeof name === "string" ? name : undefined]);
    }
    let info = renderer.backend.device?.adapterInfo;
    if (info === undefined) {
      const gpu = (globalThis.navigator as NavigatorGpuLike | undefined)?.gpu;
      info = (await gpu?.requestAdapter())?.info;
    }
    return classifyAdapter([info?.vendor, info?.architecture, info?.description, info?.device]);
  } catch {
    return "unknown";
  }
}
