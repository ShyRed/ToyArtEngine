/**
 * Test-only (never imported by `mod.ts` or the engine): the Deno real-WebGPU harness (M03 contract
 * §16.2). three.js's `WebGPURenderer` runs in Deno 2.9.5 with a fake canvas, a
 * `requestAnimationFrame` polyfill and its output redirected into a `RenderTarget` (VERIFIED, §0.1).
 * GPU tests call {@link gpuAdapterAvailable} and `ignore` themselves without an adapter.
 *
 * - {@link harnessThree}: the three module with a `WebGPURenderer` subclass whose canvas renders go
 *   into an off-screen render target (the fake canvas has no GPU context).
 * - {@link harnessAddons}: the real bloom, blur and FXAA addons, with the GTAO stage replaced by a
 *   pass-through (naga rejects GTAO's WGSL in Deno, §0.1, §16.1).
 * - {@link renderFrame}: one Frame of the render System bodies in schedule order.
 *
 * @module
 */

import type { RenderBackend } from "./render_backend.ts";
import type { RenderTarget, ThreeModule } from "./three_types.ts";
import type { AoNode, PostAddons, PostTsl } from "./three_types_post.ts";

interface NavigatorGpu {
  readonly gpu?: { requestAdapter(): Promise<unknown> };
}

let adapterCheck: Promise<boolean> | null = null;

/** True when Deno exposes a WebGPU adapter (cached). */
export function gpuAdapterAvailable(): Promise<boolean> {
  adapterCheck ??= (async () => {
    try {
      const gpu = (globalThis.navigator as NavigatorGpu | undefined)?.gpu;
      return (await gpu?.requestAdapter()) != null;
    } catch {
      return false;
    }
  })();
  return adapterCheck;
}

/** three's internal animation loop needs `requestAnimationFrame`; Deno has none. */
export function installAnimationFramePolyfill(): void {
  const scope = globalThis as unknown as Record<string, unknown>;
  scope.requestAnimationFrame ??= (callback: (time: number) => void) =>
    setTimeout(() => callback(performance.now()), 16);
  scope.cancelAnimationFrame ??= (id: number) => clearTimeout(id);
}

/** A canvas stand-in: three only touches its GPU context when rendering to the canvas. */
export function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  const target = new EventTarget() as EventTarget & Record<string, unknown>;
  Object.assign(target, {
    width,
    height,
    style: {},
    getContext() {
      throw new Error("the Deno GPU harness has no canvas context");
    },
  });
  return target as unknown as HTMLCanvasElement;
}

/** A container stand-in of a fixed size. */
export function fakeContainer(width: number, height: number): HTMLElement {
  return { clientWidth: width, clientHeight: height } as HTMLElement;
}

/** The harness three module and its off-screen output target. */
export interface HarnessThree {
  readonly three: ThreeModule;
  /** Where canvas renders go (RGBA8, the canvas size). */
  readonly output: () => RenderTarget | null;
}

/**
 * Loads `three/webgpu` and returns it with a `WebGPURenderer` subclass whose renders to the canvas
 * (`setRenderTarget(null)`) go into an RGBA8 render target of the drawing-buffer size instead.
 */
export async function harnessThree(): Promise<HarnessThree> {
  installAnimationFramePolyfill();
  const module = (await import("three/webgpu")) as unknown as ThreeModule;
  let output: ResizableTarget | null = null;
  const redirect = (renderer: HarnessRendererBase): RenderTarget => {
    const size = renderer.getDrawingBufferSize(new module.Vector2());
    if (output === null) {
      output = new module.RenderTarget(size.x, size.y) as ResizableTarget;
    } else if (output.width !== size.x || output.height !== size.y) {
      output.setSize(size.x, size.y);
    }
    return output;
  };
  const Base = module.WebGPURenderer as unknown as new (parameters: unknown) => HarnessRendererBase;
  class HarnessRenderer extends Base {
    override setRenderTarget(target: RenderTarget | null, face?: number, level?: number): void {
      super.setRenderTarget(target ?? redirect(this), face, level);
    }
  }
  const three = { ...module, WebGPURenderer: HarnessRenderer } as unknown as ThreeModule;
  return { three, output: () => output };
}

/** A render target three can resize. */
interface ResizableTarget extends RenderTarget {
  setSize(width: number, height: number): void;
}

/** The renderer members the harness subclass overrides or calls. */
interface HarnessRendererBase {
  setRenderTarget(target: RenderTarget | null, face?: number, level?: number): void;
  getDrawingBufferSize(target: { x: number; y: number }): { x: number; y: number };
}

/**
 * Deno has no `Image`: `SMAANode` decodes its lookup textures through one in its constructor. The
 * stand-in never loads, so those textures stay at three's empty default (the passes still build
 * and run; only the blend weights are flat).
 */
function installImageStandIn(): void {
  const scope = globalThis as unknown as Record<string, unknown>;
  scope.Image ??= class HarnessImage {
    src = "";
    width = 0;
    height = 0;
    onload: (() => void) | null = null;
  };
}

/**
 * The real post addons with GTAO replaced by a pass-through (occlusion 1 everywhere), plus SMAA
 * and the cascaded shadow node (M21 §7, §8.1).
 */
export async function harnessAddons(three: ThreeModule): Promise<PostAddons> {
  installImageStandIn();
  const [bloom, blur, fxaa, smaa, csm] = await Promise.all([
    import("three/addons/tsl/display/BloomNode.js"),
    import("three/addons/tsl/display/GaussianBlurNode.js"),
    import("three/addons/tsl/display/FXAANode.js"),
    import("three/addons/tsl/display/SMAANode.js"),
    import("three/addons/csm/CSMShadowNode.js"),
  ]);
  const tsl = three.TSL as unknown as PostTsl;
  return {
    ao: () => {
      const node = tsl.vec4(1, 1, 1, 1) as unknown as AoNode & Record<string, unknown>;
      Object.assign(node, {
        resolutionScale: 1,
        useTemporalFiltering: false,
        radius: tsl.uniform(0.5),
        samples: { value: 0 },
        getTextureNode: () => tsl.vec4(1, 1, 1, 1),
        dispose: () => {},
      });
      return node;
    },
    bloom: (bloom as { bloom: PostAddons["bloom"] }).bloom,
    gaussianBlur: (blur as { gaussianBlur: PostAddons["gaussianBlur"] }).gaussianBlur,
    fxaa: (fxaa as { fxaa: PostAddons["fxaa"] }).fxaa,
    smaa: (smaa as { smaa: PostAddons["smaa"] }).smaa,
    csm: (csm as { CSMShadowNode: NonNullable<PostAddons["csm"]> }).CSMShadowNode,
  };
}

/** One Frame of the render System bodies, in §11.1 order (after the Tick's snapshot). */
export function renderFrame(backend: RenderBackend): void {
  backend.quality();
  backend.style();
  backend.sync();
  backend.skinning();
  backend.particles();
  backend.camera();
  backend.lights();
  backend.cull();
  backend.draw();
}
