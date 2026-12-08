/**
 * Cascades and PCSS on real WebGPU in Deno (M21 contract §0.1, §8.1): `CSMShadowNode` with two
 * cascades renders a box's shadow onto a floor, gets the §8.1 bias and the PCSS filter on every
 * cascade, and a camera projection change updates the splits without a new pipeline. The
 * forced-WebGL2 smoke Frame is `render_nodes.e2e.ts`. Ignored without a WebGPU adapter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { SHADOW_DEPTH_BIAS } from "../../shadows/shadow_mode.ts";
import {
  fakeCanvas,
  gpuAdapterAvailable,
  harnessAddons,
  harnessThree,
} from "../gpu_test_harness.ts";
import { livePipelineCount, type PipelineCacheOwner } from "../quality/pipeline_count.ts";
import type { RenderTarget } from "../three_types.ts";
import { createCascades } from "./cascades.ts";
import { createPcssFilter } from "./pcss_filter.ts";

const hasAdapter = await gpuAdapterAvailable();

/** Loosely typed three members this test builds a scene with. */
type Loose = Record<string, unknown> & {
  // deno-lint-ignore no-explicit-any
  [key: string]: any;
};

async function shadowScene(withPcss: boolean) {
  const harness = await harnessThree();
  const three = harness.three as unknown as Loose;
  const addons = await harnessAddons(harness.three);
  const renderer = new three.WebGPURenderer({ canvas: fakeCanvas(128, 96), antialias: false });
  await renderer.init();
  renderer.setSize(128, 96, false);
  renderer.shadowMap.enabled = true;
  const scene = new three.Scene();
  const floorMaterial = new three.MeshStandardNodeMaterial();
  floorMaterial.color.setRGB(0.8, 0.8, 0.8);
  const floor = new three.Mesh(new three.BoxGeometry(20, 0.1, 20), floorMaterial);
  floor.position.set(0, -0.05, 0);
  floor.receiveShadow = true;
  const box = new three.Mesh(new three.BoxGeometry(1, 2, 1), new three.MeshStandardNodeMaterial());
  box.position.set(0, 1, 0);
  box.castShadow = true;
  box.receiveShadow = true;
  const light = new three.DirectionalLight(0xffffff, 3);
  light.position.set(4, 8, 2);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.camera.near = 0.5;
  light.shadow.camera.far = 120;
  scene.add(floor, box, light, light.target, new three.AmbientLight(0xffffff, 0.3));
  const camera = new three.PerspectiveCamera(50, 128 / 96, 0.1, 100);
  camera.position.set(0, 4, 8);
  camera.lookAt(0, 0, 0);
  const filter = withPcss ? createPcssFilter(harness.three) : null;
  const cascades = createCascades(addons.csm!, light, filter);
  light.shadow.shadowNode = cascades.node;
  const render = async () => {
    renderer.render(scene, camera);
    const output = harness.output() as RenderTarget;
    return (await renderer.readRenderTargetPixelsAsync(output, 0, 0, 128, 96)) as Uint8Array;
  };
  return { renderer, light, camera, cascades, filter, render };
}

/** Pixels darker than half the brightest pixel (the shadowed floor). */
function darkPixels(pixels: Uint8Array): number {
  let brightest = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    brightest = Math.max(brightest, pixels[index] + pixels[index + 1] + pixels[index + 2]);
  }
  let dark = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index] + pixels[index + 1] + pixels[index + 2] < brightest / 2) dark++;
  }
  return dark;
}

for (const withPcss of [false, true]) {
  Deno.test({
    name: `cascades on WebGPU (${withPcss ? "PCSS" : "PCF"}): 2 cascades, §8.1 bias, shadow drawn`,
    ignore: !hasAdapter,
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
      const logs = captureLogs();
      const scene = await shadowScene(withPcss);
      try {
        await scene.render();
        scene.cascades.update({ intensity: 1, radius: 3 });
        const pixels = await scene.render();
        const lights = scene.cascades.node.lights;
        assertEquals(lights.length, 2);
        for (const cascade of lights) {
          assertEquals(cascade.shadow.bias, SHADOW_DEPTH_BIAS);
          assertEquals(cascade.shadow.radius, 3);
          assert(cascade.shadow.normalBias > 0);
          assertEquals(cascade.shadow.filterNode ?? null, scene.filter);
        }
        assert(darkPixels(pixels) > 50, `the box casts a shadow (${darkPixels(pixels)} dark)`);
        // A projection change moves the splits by uniforms and light placement only.
        const before = livePipelineCount(scene.renderer as PipelineCacheOwner);
        scene.camera.fov = 40;
        scene.camera.updateProjectionMatrix();
        scene.cascades.update({ intensity: 1, radius: 3 });
        await scene.render();
        assertEquals(livePipelineCount(scene.renderer as PipelineCacheOwner), before);
        assertEquals(logs.records.filter((record) => record.level === "error"), []);
      } finally {
        scene.light.dispose();
        scene.renderer.dispose();
        logs.dispose();
      }
    },
  });
}
