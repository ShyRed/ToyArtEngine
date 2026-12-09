/**
 * Grass Fields on a real GPU (REN-38, §12.2): a field draws blades, an empty density grid draws
 * nothing, a Grass Bender changes the picture around it, and beyond the blade range the field
 * still draws (cards). Runs the WebGPU backend in Deno through wgpu; ignored without an adapter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { encodeGrassDensity } from "@toyart/procgen";
import { qualitySettings } from "../../quality.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import type { Any } from "./grass_material.ts";
import { GrassRenderer } from "./grass_renderer.ts";

const adapter = await navigator.gpu?.requestAdapter().catch(() => null) ?? null;

const SIZE = 128;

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
  const scene = new three.Scene();
  scene.add(new three.AmbientLight(0xffffff, 3));
  const camera = new three.PerspectiveCamera(50, 1, 0.05, 100);
  const simulation = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const world = simulation.world;
  const grass = new GrassRenderer(three, scene, world, qualitySettings("high"));
  grass.start();
  return { three, renderer, target, scene, camera, world, grass };
}

type Rig = Awaited<ReturnType<typeof createRig>>;

/** Renders one Frame from (x, y, z) looking at the origin; returns the RGBA pixels. */
async function render(rig: Rig, eye: readonly [number, number, number]): Promise<Uint8Array> {
  rig.camera.position.set(...eye);
  rig.camera.lookAt(0, 0, 0);
  rig.camera.updateMatrixWorld();
  rig.grass.frame(rig.camera.position, 0);
  rig.renderer.render(rig.scene, rig.camera);
  return await rig.renderer.readRenderTargetPixelsAsync(rig.target, 0, 0, SIZE, SIZE);
}

function litPixels(pixels: Uint8Array): number {
  let lit = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 12) lit++;
  }
  return lit;
}

function differingPixels(a: Uint8Array, b: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (
      Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24
    ) count++;
  }
  return count;
}

const NEAR: readonly [number, number, number] = [0, 0.9, 2.2];

Deno.test({
  name: "GPU: a Grass Field draws blades; an empty grid draws nothing; a bender bends them",
  ignore: adapter === null,
  async fn() {
    const rig = await createRig();
    try {
      const field = rig.world.spawn({
        transform: { position: { x: 0, y: 0, z: 0 } },
        grassField: { size: { x: 4, y: 4 }, height: 0.3, bladesPerM2: 300 },
      });
      rig.world.flush();
      const grown = await render(rig, NEAR);
      assert(rig.grass.stats.blades > 1000, `blades ${rig.grass.stats.blades}`);
      const lit = litPixels(grown);
      assert(lit > SIZE * SIZE * 0.05, `only ${lit} lit pixels`);
      const greenish = grown.reduce((sum, value, i) => (i % 4 === 1 ? sum + value : sum), 0) >
        grown.reduce((sum, value, i) => (i % 4 === 2 ? sum + value : sum), 0);
      assert(greenish, "grass reads green rather than blue");

      rig.world.spawn({
        transform: { position: { x: 0, y: 0, z: 0.5 } },
        grassBender: { radius: 1.2, strength: 1 },
      });
      rig.world.flush();
      const bent = await render(rig, NEAR);
      assertEquals(rig.grass.stats.benders, 1);
      const changed = differingPixels(grown, bent);
      assert(changed > 200, `the bender changed only ${changed} pixels`);

      field.grassField!.density.data = encodeGrassDensity(new Uint8Array(64)); // 8 × 8 cells, empty
      const empty = await render(rig, NEAR);
      assertEquals(litPixels(empty), 0);
    } finally {
      rig.grass.dispose();
      rig.renderer.dispose();
    }
  },
});

/** Lit pixels in the columns [from, to) of the image. */
function litPixelsInColumns(pixels: Uint8Array, from: number, to: number): number {
  let lit = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const column = (i / 4) % SIZE;
    if (column < from || column >= to) continue;
    if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 12) lit++;
  }
  return lit;
}

Deno.test({
  name: "GPU: every field draws through one shared material with its own density and seed",
  ignore: adapter === null,
  async fn() {
    const rig = await createRig();
    try {
      const full = rig.world.spawn({
        transform: { position: { x: -1.6, y: 0, z: 0 } },
        grassField: { size: { x: 3, y: 3 }, height: 0.3, bladesPerM2: 300, seed: 1 },
      });
      rig.world.spawn({
        transform: { position: { x: 1.6, y: 0, z: 0 } },
        grassField: {
          size: { x: 3, y: 3 },
          height: 0.3,
          bladesPerM2: 300,
          density: { cellM: 0.5, data: encodeGrassDensity(new Uint8Array(36)) }, // 6 × 6, empty
        },
      });
      rig.world.flush();
      const eye: readonly [number, number, number] = [0, 2.5, 5];
      const first = await render(rig, eye);
      const draws: Any[] = [];
      rig.scene.traverse((object: Any) => {
        if (/^toyart:grass:entity:/.test(object.name)) draws.push(object);
      });
      assertEquals(draws.length, 4, "two fields, blades and cards each");
      for (const draw of draws) {
        const shared = draw.name.endsWith(":blades")
          ? rig.grass.materials.blades
          : rig.grass.materials.cards;
        assert(draw.material === shared, `${draw.name} draws through the shared material`);
      }
      const left = litPixelsInColumns(first, 0, SIZE * 0.4);
      const right = litPixelsInColumns(first, SIZE * 0.6, SIZE);
      assert(left > 300, `the full field draws (${left} lit pixels)`);
      assertEquals(right, 0, "the empty field draws nothing");

      full.grassField!.seed = 2; // only the seed: no rebuild, the shader reads it per Frame
      const reseeded = await render(rig, eye);
      const changed = differingPixels(first, reseeded);
      assert(changed > 100, `a new seed moved only ${changed} pixels`);
    } finally {
      rig.grass.dispose();
      rig.renderer.dispose();
    }
  },
});

Deno.test({
  name: "GPU: the warm-up draws compile the grass pipelines with no field in range",
  ignore: adapter === null,
  async fn() {
    const rig = await createRig();
    try {
      const drawCalls = () => {
        rig.grass.frame(rig.camera.position, 0);
        rig.renderer.render(rig.scene, rig.camera);
        return rig.renderer.info.render.drawCalls; // read before the next tick resets it
      };
      await render(rig, NEAR);
      assertEquals(drawCalls(), 0, "no field: nothing draws in play");
      rig.grass.setWarmUp(true);
      assert(rig.grass.materials.warmingUp);
      assertEquals(drawCalls(), 2, "the blade and card warm-up draws");
      const pixels = await render(rig, NEAR);
      assertEquals(litPixels(pixels), 0, "the warm-up draws collapse to nothing");
      rig.grass.setWarmUp(false);
      assert(!rig.grass.materials.warmingUp);
      assertEquals(drawCalls(), 0);
    } finally {
      rig.grass.dispose();
      rig.renderer.dispose();
    }
  },
});

Deno.test({
  name: "GPU: beyond the blade range a Grass Field still draws (cards)",
  ignore: adapter === null,
  async fn() {
    const rig = await createRig();
    try {
      rig.grass.applyQuality({
        ...qualitySettings("low"),
        grassBladeRangeM: 1,
        drawDistanceScale: 1,
      });
      rig.world.spawn({
        transform: { position: { x: 0, y: 0, z: 0 } },
        grassField: { size: { x: 8, y: 8 }, height: 0.4 },
      });
      rig.world.flush();
      const pixels = await render(rig, [0, 1.2, 5.5]);
      assertEquals(rig.grass.stats.blades, 0);
      assert(rig.grass.stats.cards > 0);
      const lit = litPixels(pixels);
      assert(lit > 200, `only ${lit} lit card pixels`);
    } finally {
      rig.grass.dispose();
      rig.renderer.dispose();
    }
  },
});
