/**
 * A real Owner Batch on a real GPU (PERF-15; M23 §4.4, §4.8): an owner drawn through
 * `OwnerBatches` with the shipped `generatedInstanced` toy material (its vec3 `ownerState`, sway
 * and fade position node, instance origin) dithers about half at fade 0.5, draws no pixel when
 * hidden, and casts no shadow when hidden (the shadow depth pass reuses the collapsing position
 * node). Fading and hiding build no pipeline. Runs the WebGPU backend in Deno through wgpu;
 * ignored without an adapter.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { generatedMesh, roundedBox } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { ColorResolver } from "../color_resolver.ts";
import { GeneratedMeshCache } from "../generated/generated_mesh_cache.ts";
import type { GeneratedPlacement } from "../generated/generated_types.ts";
import { createGeneratedVertexStage } from "../generated/generated_vertex.ts";
import type { Any } from "../grass/grass_material.ts";
import { ToyMaterials } from "../materials/toy_materials.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import { adapter, cameraAt, createRig, type Rig, SIZE } from "./impostor_gpu_test_kit.ts";
import { OwnerBatches } from "./owner_batches.ts";

const SPECIES = "block#1";

/**
 * Two owners of a 1 m block species in one real Owner Batch (one 64 m cell), over a lit ground
 * that takes shadows: the one in view, and one behind the camera and outside the shadow camera
 * that stays shown, so the batch keeps drawing while the first is hidden (its instance must
 * collapse in the material, not by the batch's `visible`).
 */
function ownerScene(rig: Rig) {
  const { three, renderer } = rig;
  renderer.shadowMap.enabled = true;
  const sim = createSimulation({ plugins: [createStylePlugin({ style: "diorama" })] });
  const world = sim.world;
  const style = world.resource("style");
  const uniforms = new StyleUniforms(three);
  uniforms.upload(style, 1);
  const colors = new ColorResolver();
  const materials = new ToyMaterials(three, uniforms.shared, {
    generatedStage: createGeneratedVertexStage(three).stage,
    colors,
  });
  materials.applyStyle(uniforms, style);
  const framePalette = Float64Array.from(style.paletteVector.values);
  const cache = new GeneratedMeshCache(three, colors, () => ({ style, framePalette }));
  const scene = new three.Scene();
  const owners = new OwnerBatches({
    three,
    world,
    scene,
    materials: materials.generatedMaterials(),
    cache,
  });
  const placement: GeneratedPlacement = {
    meshKey: "block",
    mesh: generatedMesh([
      roundedBox({ slot: "cream", family: "felt", size: { x: 1, y: 1, z: 1 } }),
    ], []),
    transforms: Float32Array.of(0, 1.5, 0, 0, 1), // floating 1.5 m above the ground
    tints: null,
    ranks: Float32Array.of(0.5),
    thins: false, // casts a shadow
    fades: false,
  };
  const owner = world.spawn({ transform: {} });
  const other = world.spawn({ transform: { position: { x: 30, y: 0, z: 30 } } });
  world.flush();
  for (const each of [owner, other]) {
    const entry = owners.acquireMesh(SPECIES, placement);
    cache.advanceColors(entry, 1e9);
    owners.setOwner(each, SPECIES, [{ placement, entry }]);
  }
  owners.sync({ x: 0, y: 0, z: 0 });

  const ground = new three.Mesh(
    new three.PlaneGeometry(40, 40),
    new three.MeshLambertNodeMaterial({ color: 0xffffff }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  scene.add(new three.AmbientLight(0xffffff, 0.3));
  const sun = new three.DirectionalLight(0xffffff, 2);
  sun.position.set(6, 10, 0); // the shadow falls towards −x, beside the block
  sun.castShadow = true;
  sun.shadow.camera.left = -8;
  sun.shadow.camera.right = 8;
  sun.shadow.camera.top = 8;
  sun.shadow.camera.bottom = -8;
  scene.add(sun, sun.target);
  const camera = cameraAt(three, [0, 9, 7], { x: -1, y: 0.5, z: 0 });
  return { owners, owner, scene, camera, dispose: () => owners.dispose() };
}

/** Pixel luminances (0..255) of `scene` seen from `camera`. */
async function luminances(rig: Rig, scene: Any, camera: Any): Promise<number[]> {
  rig.renderer.setRenderTarget(rig.target);
  rig.renderer.render(scene, camera);
  const pixels: Uint8Array = await rig.renderer.readRenderTargetPixelsAsync(
    rig.target,
    0,
    0,
    SIZE,
    SIZE,
  );
  const out: number[] = [];
  for (let i = 0; i < pixels.length; i += 4) {
    out.push(0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]);
  }
  return out;
}

Deno.test({
  name: "GPU: a real Owner Batch dithers at fade 0.5; hidden it draws no pixel and no shadow",
  ignore: adapter === null,
  fn: async () => {
    const rig = await createRig();
    const { owners, owner, scene, camera, dispose } = ownerScene(rig);
    try {
      const frame = async (fade: number, hidden: boolean) => {
        owners.setOwnerState(owner.id, fade, hidden);
        owners.flush();
        return await luminances(rig, scene, camera);
      };
      const empty = await frame(0, true); // the lit ground alone: no block, no shadow
      const programs = rig.renderer.info.memory.programs; // the batch drew (the other owner)
      const groundLevel = empty.slice().sort((a, b) => a - b)[Math.floor(empty.length / 2)];
      const differs = (pixels: readonly number[]) =>
        pixels.filter((value, i) => Math.abs(value - empty[i]) > 8).length;
      const shadowed = (pixels: readonly number[]) =>
        pixels.filter((value) => value < groundLevel * 0.75).length;
      assert(shadowed(empty) < 10, `a hidden owner casts no shadow (${shadowed(empty)} px)`);
      const whole = await frame(0, false);
      assert(differs(whole) > 100, `the shown owner changes ${differs(whole)} px`);
      assert(shadowed(whole) > 50, `the shown owner casts a shadow (${shadowed(whole)} px)`);
      const half = differs(await frame(0.5, false));
      assert(half > differs(whole) * 0.3 && half < differs(whole) * 0.85, `${half} of whole`);
      const hidden = await frame(1, true);
      assert(differs(hidden) === 0, `hidden: no pixel and no shadow (${differs(hidden)} px)`);
      assert(differs(await frame(0, false)) === differs(whole), "shown again");
      assert(rig.renderer.info.memory.programs === programs, "fade and hide build no pipeline");
    } finally {
      dispose();
      rig.renderer.dispose();
    }
  },
});
