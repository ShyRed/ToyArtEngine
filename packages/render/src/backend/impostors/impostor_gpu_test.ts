/**
 * Impostors on a real GPU (REN-39, §13): the baker fills every atlas cell; a card covers about the
 * pixels its meshes cover from two different directions (so the card is upright and shows the
 * right view); at fade 0.5 the dither covers about half of it. Runs the WebGPU backend in Deno
 * through wgpu; ignored without an adapter.
 *
 * @module
 */

import { assert } from "@std/assert";
import { IMPOSTOR_GRID } from "../../impostors/impostor_views.ts";
import type { Any } from "../grass/grass_material.ts";
import { atlasCellRect, atlasSize, createImpostorAtlas } from "./impostor_atlas.ts";
import { bakeImpostor, type ImpostorBounds } from "./impostor_baker.ts";
import { ImpostorBatches } from "./impostor_batches.ts";

const adapter = await navigator.gpu?.requestAdapter().catch(() => null) ?? null;

const SIZE = 128;
const VIEW = 32;

async function createRig() {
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

type Rig = Awaited<ReturnType<typeof createRig>>;

/**
 * A cone standing on the origin, tip up, with a block sticking out towards +x near the top: seen
 * from +z the block is on the right, from +x it is in front, so upside-down or wrong views show.
 */
function sources(three: Any): Any[] {
  const material = new three.MeshBasicNodeMaterial();
  material.colorNode = three.TSL.vec3(1, 0.2, 0.1);
  const cone = new three.Mesh(new three.ConeGeometry(0.5, 2, 16), material);
  cone.position.set(0, 1, 0);
  const block = new three.Mesh(new three.BoxGeometry(0.9, 0.3, 0.3), material);
  block.position.set(0.6, 1.5, 0);
  return [cone, block];
}

async function coverage(rig: Rig, scene: Any, camera: Any): Promise<boolean[]> {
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

/** Overlap (intersection over union) of the meshes and the card seen from `eye`. */
async function overlapFrom(
  rig: Rig,
  meshes: readonly Any[],
  bounds: ImpostorBounds,
  atlas: Any,
  eye: readonly [number, number, number],
): Promise<number> {
  const { three } = rig;
  const camera = new three.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(...eye);
  camera.lookAt(bounds.centre.x, bounds.centre.y, bounds.centre.z);
  camera.updateMatrixWorld();
  const meshScene = new three.Scene();
  for (const mesh of meshes) meshScene.add(mesh.clone());
  const reference = await coverage(rig, meshScene, camera);
  const cardScene = new three.Scene();
  const batches = new ImpostorBatches(three, cardScene, true);
  batches.setSpecies("test#0", { atlas, radius: bounds.radius });
  batches.begin();
  batches.add("test#0", bounds.centre.x, bounds.centre.y, bounds.centre.z, 1);
  batches.end();
  const card = await coverage(rig, cardScene, camera);
  batches.dispose();
  let both = 0, either = 0;
  for (let i = 0; i < card.length; i++) {
    if (card[i] && reference[i]) both++;
    if (card[i] || reference[i]) either++;
  }
  assert(either > 100, `the meshes cover ${either} pixels`);
  return both / either;
}

Deno.test({
  name: "GPU: a baked Impostor fills every view; its card matches the meshes from two sides",
  ignore: adapter === null,
  async fn() {
    const rig = await createRig();
    const { three, renderer } = rig;
    try {
      const meshes = sources(three);
      const atlas = createImpostorAtlas(three, VIEW);
      const light = {
        direction: { x: -0.3, y: -1, z: -0.2 },
        color: 0xffffff,
        intensity: 2,
        ambient: 1,
      };
      const bounds = bakeImpostor(three, renderer, meshes, light, atlas, VIEW);
      assert(bounds !== null, "no bounds");
      const edge = atlasSize(VIEW);
      const atlasPixels: Uint8Array = await renderer.readRenderTargetPixelsAsync(
        atlas,
        0,
        0,
        edge,
        edge,
      );
      for (let cell = 0; cell < IMPOSTOR_GRID * IMPOSTOR_GRID; cell++) {
        const rect = atlasCellRect(cell, VIEW);
        let opaque = 0;
        for (let y = 0; y < VIEW; y++) {
          for (let x = 0; x < VIEW; x++) {
            if (atlasPixels[((rect.y + y) * edge + rect.x + x) * 4 + 3] > 128) opaque++;
          }
        }
        assert(opaque > VIEW * VIEW * 0.05, `cell ${cell}: ${opaque} opaque pixels`);
      }
      const fromFront = await overlapFrom(rig, meshes, bounds, atlas, [0, 1.6, 9]);
      assert(fromFront > 0.6, `from +z the card and meshes overlap ${fromFront}`);
      const fromSide = await overlapFrom(rig, meshes, bounds, atlas, [9, 2.4, 1]);
      assert(fromSide > 0.6, `from +x the card and meshes overlap ${fromSide}`);
      atlas.dispose();
    } finally {
      renderer.dispose();
    }
  },
});

Deno.test({
  name: "GPU: at fade 0.5 the card's dither covers about half of it",
  ignore: adapter === null,
  async fn() {
    const rig = await createRig();
    const { three, renderer } = rig;
    try {
      const atlas = createImpostorAtlas(three, VIEW);
      const light = { direction: { x: 0, y: -1, z: 0 }, color: 0xffffff, intensity: 2, ambient: 1 };
      const bounds = bakeImpostor(three, renderer, sources(three), light, atlas, VIEW)!;
      const camera = new three.PerspectiveCamera(30, 1, 0.1, 100);
      camera.position.set(0, 1.6, 9);
      camera.lookAt(0, 1, 0);
      camera.updateMatrixWorld();
      const scene = new three.Scene();
      const batches = new ImpostorBatches(three, scene, true);
      batches.setSpecies("test#0", { atlas, radius: bounds.radius });
      const covered = async (fade: number) => {
        batches.begin();
        batches.add("test#0", bounds.centre.x, bounds.centre.y, bounds.centre.z, fade);
        batches.end();
        return (await coverage(rig, scene, camera)).filter(Boolean).length;
      };
      const full = await covered(1);
      const half = await covered(0.5);
      assert(full > 100, `full card covers ${full}`);
      assert(half > full * 0.3 && half < full * 0.7, `fade 0.5 covers ${half} of ${full}`);
      batches.dispose();
      atlas.dispose();
    } finally {
      renderer.dispose();
    }
  },
});
