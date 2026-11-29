/**
 * Test-only (never imported by `mod.ts`): real WebGPU in Deno for the M04 model GPU tests
 * (`morph_import_gpu_test.ts`, `skinned_hull_gpu_test.ts`). Loads the wind-up toy fixture through
 * the real `mesh` loader on the harness three module, and renders white-on-black masks of a scene
 * through an orthographic camera framing the toy. Callers `ignore` themselves without an adapter.
 *
 * @module
 */

import type { AssetManifestEntry } from "@toyart/assets";
import { GltfAddons } from "../assets/load_gltf_addons.ts";
import { createMeshLoader } from "../assets/mesh_loader.ts";
import type { LoadedModelAsset } from "../assets/model_asset.ts";
import { fakeCanvas, harnessThree } from "../gpu_test_harness.ts";
import type { Object3D, ThreeModule } from "../three_types.ts";
import { fixtureBytes, fixtureEntry, rawFixtureBounds } from "./model_test_kit.ts";

/** The renderer members the GPU tests use. */
interface GpuRenderer {
  init(): Promise<unknown>;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  compileAsync(scene: Object3D, camera: Object3D): Promise<void>;
  render(scene: Object3D, camera: Object3D): void;
  readRenderTargetPixelsAsync(
    target: unknown,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<Uint8Array>;
  dispose(): void;
}

/** A GPU scene framing the toy, and a mask renderer. */
export interface GpuModelKit {
  readonly three: ThreeModule;
  readonly size: number;
  readonly scene: Object3D;
  /** Renders and returns 1 where a pixel's red channel is above half. */
  mask(): Promise<Uint8Array>;
  /** The toy loaded through the `mesh` loader. */
  loadToy(): Promise<LoadedModelAsset>;
  dispose(): void;
}

/** A WebGPU renderer of `size`² pixels with a black scene and an orthographic camera on the toy. */
export async function gpuModelKit(size: number): Promise<GpuModelKit> {
  const { three, output } = await harnessThree();
  const module = three as unknown as {
    WebGPURenderer: new (parameters: unknown) => GpuRenderer;
    Scene: new () => Object3D & { background: unknown };
    Color: new (r: number, g: number, b: number) => unknown;
    OrthographicCamera: new (
      left: number,
      right: number,
      top: number,
      bottom: number,
      near: number,
      far: number,
    ) => Object3D;
  };
  const renderer = new module.WebGPURenderer({ canvas: fakeCanvas(size, size), antialias: false });
  renderer.setSize(size, size, false);
  await renderer.init();
  const scene = new module.Scene();
  scene.background = new module.Color(0, 0, 0);
  const camera = new module.OrthographicCamera(-0.8, 0.8, 1.3, -0.3, 0.1, 100);
  camera.position.set(0, 0.5, 10);
  const context = { three, renderer };
  return {
    three,
    size,
    scene,
    async mask() {
      await renderer.compileAsync(scene, camera);
      renderer.render(scene, camera);
      const pixels = await renderer.readRenderTargetPixelsAsync(output(), 0, 0, size, size);
      const mask = new Uint8Array(size * size);
      for (let i = 0; i < mask.length; i++) mask[i] = pixels[i * 4] > 127 ? 1 : 0;
      return mask;
    },
    async loadToy() {
      const loader = createMeshLoader(() => context, new GltfAddons());
      const entry: AssetManifestEntry = fixtureEntry(await rawFixtureBounds());
      const result = await loader.load(entry, await fixtureBytes(), {
        id: "mesh.char-windup-toy",
        acquire: () => {
          throw new Error("unused");
        },
        log: console as never,
      });
      return result.value;
    },
    dispose: () => renderer.dispose(),
  };
}

/** Pixels set in a mask. */
export function coverage(mask: Uint8Array): number {
  let count = 0;
  for (const value of mask) count += value;
  return count;
}

/**
 * Silhouette gaps: mesh-boundary pixel edges whose outside neighbor the hull mask does not cover
 * (the hull must enclose the mesh everywhere).
 */
export function hullGaps(mesh: Uint8Array, hull: Uint8Array, size: number): number {
  let gaps = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x;
      if (mesh[i] === 0) continue;
      for (const j of [i - 1, i + 1, i - size, i + size]) {
        if (mesh[j] === 0 && hull[j] === 0) gaps++;
      }
    }
  }
  return gaps;
}
