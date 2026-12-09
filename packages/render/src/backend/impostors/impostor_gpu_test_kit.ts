/**
 * The GPU rig of the Impostor tests (REN-39, §13): a WebGPU renderer in Deno (through wgpu) with
 * a small target, the cone-and-block source meshes, pixel coverage and the mesh/card overlap.
 * Test-only.
 *
 * @module
 */

import { assert } from "@std/assert";
import type { Any } from "../grass/grass_material.ts";
import type { ImpostorBounds } from "./impostor_baker.ts";
import { ImpostorBatches, ImpostorCard } from "./impostor_batches.ts";

/** The WebGPU adapter, or null (the GPU tests are ignored then). */
export const adapter = await navigator.gpu?.requestAdapter().catch(() => null) ?? null;

/** Edge of the coverage target, px. */
export const SIZE = 128;
/** Atlas view size of the tests, px. */
export const VIEW = 32;

/** A WebGPU renderer drawing into a {@link SIZE} target. */
export async function createRig() {
  const g = globalThis as Any;
  g.requestAnimationFrame ??= (callback: (t: number) => void) =>
    setTimeout(() => callback(performance.now()), 16);
  g.cancelAnimationFrame ??= (id: number) => clearTimeout(id);
  const three: Any = await import("three/webgpu");
  const canvas = {
    width: SIZE,
    height: SIZE,
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getContext() {
      throw new Error("no canvas context in Deno");
    },
  };
  const renderer = new three.WebGPURenderer({ canvas, antialias: false });
  await renderer.init();
  const target = new three.RenderTarget(SIZE, SIZE);
  renderer.setRenderTarget(target);
  renderer.setClearColor(new three.Color(0, 0, 0), 1);
  return { three, renderer, target };
}

/** The rig of {@link createRig}. */
export type Rig = Awaited<ReturnType<typeof createRig>>;

/**
 * A cone standing on the origin, tip up, with a block sticking out towards +x near the top: seen
 * from +z the block is on the right, from +x it is in front, so upside-down or wrong views show.
 */
export function sources(three: Any): Any[] {
  const material = new three.MeshBasicNodeMaterial();
  material.colorNode = three.TSL.vec3(1, 0.2, 0.1);
  const cone = new three.Mesh(new three.ConeGeometry(0.5, 2, 16), material);
  cone.position.set(0, 1, 0);
  const block = new three.Mesh(new three.BoxGeometry(0.9, 0.3, 0.3), material);
  block.position.set(0.6, 1.5, 0);
  return [cone, block];
}

/** Which target pixels `scene` covers from `camera` (red above 60). */
export async function coverage(rig: Rig, scene: Any, camera: Any): Promise<boolean[]> {
  rig.renderer.setRenderTarget(rig.target);
  rig.renderer.render(scene, camera);
  const pixels: Uint8Array = await rig.renderer.readRenderTargetPixelsAsync(
    rig.target,
    0,
    0,
    SIZE,
    SIZE,
  );
  const out: boolean[] = [];
  for (let i = 0; i < pixels.length; i += 4) out.push(pixels[i] > 60);
  return out;
}

/** A camera at `eye` looking at `at`. */
export function cameraAt(
  three: Any,
  eye: readonly [number, number, number],
  at: { readonly x: number; readonly y: number; readonly z: number },
): Any {
  const camera = new three.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(...eye);
  camera.lookAt(at.x, at.y, at.z);
  camera.updateMatrixWorld();
  return camera;
}

/** The pixels a species' card at `fade` covers from `camera`. */
export async function cardCoverage(
  rig: Rig,
  texture: Any,
  bounds: ImpostorBounds,
  camera: Any,
  fade: number,
): Promise<boolean[]> {
  const scene = new rig.three.Scene();
  const batches = new ImpostorBatches(rig.three, scene, true);
  batches.setSpecies("test#0", { texture, radius: bounds.radius });
  batches.begin();
  const card = new ImpostorCard();
  card.x = bounds.centre.x;
  card.y = bounds.centre.y;
  card.z = bounds.centre.z;
  card.fade = fade;
  batches.add("test#0", card);
  batches.end();
  const covered = await coverage(rig, scene, camera);
  batches.dispose();
  return covered;
}

/** Overlap (intersection over union) of the meshes and the card (atlas `texture`) seen from `eye`. */
export async function overlapFrom(
  rig: Rig,
  meshes: readonly Any[],
  bounds: ImpostorBounds,
  texture: Any,
  eye: readonly [number, number, number],
): Promise<number> {
  const camera = cameraAt(rig.three, eye, bounds.centre);
  const meshScene = new rig.three.Scene();
  for (const mesh of meshes) meshScene.add(mesh.clone());
  const reference = await coverage(rig, meshScene, camera);
  const card = await cardCoverage(rig, texture, bounds, camera, 1);
  let both = 0, either = 0;
  for (let i = 0; i < card.length; i++) {
    if (card[i] && reference[i]) both++;
    if (card[i] || reference[i]) either++;
  }
  assert(either > 100, `the meshes cover ${either} pixels`);
  return both / either;
}
