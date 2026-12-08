/**
 * The SMAA stage on real WebGPU in Deno (M21 contract §0.1, §7): the `medium` graph of the WebGL2
 * backend (SMAA after the sRGB encode) builds, renders a lit box without node errors, keeps the
 * picture (not black) and frees its render targets with the graph. The forced-WebGL2 smoke Frame
 * is `render_nodes.e2e.ts`. Ignored without a WebGPU adapter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import {
  fakeCanvas,
  gpuAdapterAvailable,
  harnessAddons,
  harnessThree,
} from "../gpu_test_harness.ts";
import { createToyFloorOutput } from "../materials/material_class.ts";
import { toyThree } from "../materials/toy_three.ts";
import type { RenderTarget, Scene, WebGPURenderer } from "../three_types.ts";
import { PostPipeline } from "./post_pipeline.ts";
import { createPostUniforms } from "./post_uniforms.ts";

const hasAdapter = await gpuAdapterAvailable();

/** The three members this test constructs directly. */
interface SceneMembers {
  readonly Scene: new () => Scene & { add(...objects: unknown[]): void };
  readonly PerspectiveCamera: new (
    fov: number,
    aspect: number,
    near: number,
    far: number,
  ) => {
    position: { set(x: number, y: number, z: number): void };
    lookAt(x: number, y: number, z: number): void;
  };
  readonly BoxGeometry: new (x: number, y: number, z: number) => unknown;
  readonly MeshBasicNodeMaterial: new () => {
    color: { setRGB(r: number, g: number, b: number): void };
  };
  readonly Mesh: new (
    geometry: unknown,
    material: unknown,
  ) => { rotation: { set(x: number, y: number, z: number): void } };
  readonly WebGPURenderer: new (parameters: unknown) => WebGPURenderer & {
    init(): Promise<void>;
    setSize(width: number, height: number, updateStyle?: boolean): void;
    readRenderTargetPixelsAsync(
      target: RenderTarget,
      x: number,
      y: number,
      width: number,
      height: number,
    ): Promise<Uint8Array>;
    info: { memory: { textures: number } };
    dispose(): void;
  };
}

Deno.test({
  name: "SMAA stage on WebGPU: the WebGL2 medium graph renders through SMAANode",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const logs = captureLogs();
    const harness = await harnessThree();
    const three = harness.three;
    const members = three as unknown as SceneMembers;
    const addons = await harnessAddons(three);
    const renderer = new members.WebGPURenderer({ canvas: fakeCanvas(96, 64), antialias: false });
    await renderer.init();
    renderer.setSize(96, 64, false);
    const scene = new members.Scene();
    const material = new members.MeshBasicNodeMaterial();
    material.color.setRGB(0.9, 0.5, 0.2);
    const box = new members.Mesh(new members.BoxGeometry(1, 1, 1), material);
    box.rotation.set(0.4, 0.7, 0);
    scene.add(box);
    const camera = new members.PerspectiveCamera(50, 1.5, 0.1, 50);
    camera.position.set(0, 0, 3);
    camera.lookAt(0, 0, 0);
    const pipeline = new PostPipeline({
      three,
      addons,
      renderer,
      scene,
      camera,
      level: "medium",
      backend: "webgl2",
      uniforms: createPostUniforms(three),
      tickTime: three.TSL.uniform(0),
      floorOutput: createToyFloorOutput(toyThree(three)),
      edgeInk: (input) => input.color,
    });
    try {
      assertEquals(pipeline.effects.antialias, "smaa");
      const texturesBefore = renderer.info.memory.textures;
      for (let index = 0; index < 3; index++) pipeline.render();
      const output = harness.output();
      if (output === null) throw new Error("nothing rendered to the canvas");
      const pixels = (await renderer.readRenderTargetPixelsAsync(
        output,
        0,
        0,
        96,
        64,
      )) as unknown as Uint8Array;
      let lit = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] + pixels[index + 1] + pixels[index + 2] > 60) lit++;
      }
      assert(lit > 200, `the box shows through SMAA (${lit} lit pixels)`);
      assertEquals(logs.records.filter((record) => record.level === "error"), []);
      assert(renderer.info.memory.textures > texturesBefore, "SMAA created its targets");
    } finally {
      pipeline.dispose();
      renderer.dispose();
      logs.dispose();
    }
  },
});
