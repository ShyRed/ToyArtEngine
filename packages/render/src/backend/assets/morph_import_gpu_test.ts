/**
 * Morphs on importer output (ANI-13, M04 §12.2, §13.6), real WebGPU in Deno: the Meshopt toy loaded
 * through the `mesh` loader (morph attributes de-interleaved) changes its pixel coverage when
 * `squash` = 1 on its skinned primitives. Without the de-interleave, three 0.187's WebGPU morph
 * path ignores the interleaved normalized morph targets (VERIFIED §0.1). Ignored without an adapter.
 *
 * @module
 */

import { assert } from "@std/assert";
import { gpuAdapterAvailable } from "../gpu_test_harness.ts";
import { coverage, gpuModelKit } from "../models/gpu_model_kit.ts";
import { meshesOf } from "./mesh_loader.ts";

const hasAdapter = await gpuAdapterAvailable();

Deno.test({
  name: "importer-output morphs deform on WebGPU: squash = 1 changes the toy's coverage",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const kit = await gpuModelKit(128);
    try {
      const asset = await kit.loadToy();
      const instance = asset.instantiate();
      const t = kit.three as unknown as {
        MeshBasicNodeMaterial: new () => { color: { set(v: number): void } };
      };
      const white = new t.MeshBasicNodeMaterial();
      white.color.set(0xffffff);
      const meshes = meshesOf(instance);
      for (const mesh of meshes) mesh.material = white as never;
      kit.scene.add(instance);
      const before = coverage(await kit.mask());
      for (const mesh of meshes) {
        mesh.morphTargetInfluences![mesh.morphTargetDictionary!.squash] = 1;
      }
      const after = coverage(await kit.mask());
      assert(before > 500, `the toy is drawn (${before} px)`);
      assert(Math.abs(before - after) > 50, `squash changes coverage: ${before} → ${after} px`);
    } finally {
      kit.dispose();
    }
  },
});
