/**
 * Skinned hulls on WebGPU (REN-28, M04 §12.5, exit criterion 1), real WebGPU in Deno: the toy's
 * per-primitive skinned hulls (smooth outline normal skinned through `normalLocal`, shared
 * influences) enclose the mesh silhouette with 0 gaps at the bind pose, with the head rolled 90°,
 * and with `squash` = 1. Ignored without an adapter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { meshesOf } from "../assets/mesh_loader.ts";
import { gpuAdapterAvailable } from "../gpu_test_harness.ts";
import { coverage, gpuModelKit, hullGaps } from "../models/gpu_model_kit.ts";
import type { SkinnedMesh, TraversableObject } from "../three_types_skinning.ts";
import { defineHullMaterialFactory } from "./hull_material.ts";
import { createSkinnedHull } from "./skinned_hulls.ts";

const hasAdapter = await gpuAdapterAvailable();

Deno.test({
  name: "skinned hulls: 0 silhouette gaps at bind pose, head rolled 90° and squash = 1",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const size = 256;
    const kit = await gpuModelKit(size);
    try {
      const three = kit.three;
      const asset = await kit.loadToy();
      const instance = asset.instantiate();
      const meshes = meshesOf(instance) as SkinnedMesh[];
      const t = three as unknown as {
        MeshBasicNodeMaterial: new () => { color: { set(v: number): void } };
      };
      const white = new t.MeshBasicNodeMaterial();
      white.color.set(0xffffff);
      // Width 12 px at 1080 p is about 3 px at this size: thin enough to catch a crack.
      const handle = defineHullMaterialFactory(three, three.TSL.uniform(12))(true);
      handle.color.value.set("#ffffff");
      handle.opacity.value = 1;
      const hulls = meshes.map((mesh) => {
        mesh.material = white as never;
        const hull = createSkinnedHull(three, mesh, handle.material);
        // A sibling with the same (identity) local transform: hidden meshes keep their hulls drawn.
        (mesh as unknown as TraversableObject).parent!.add(hull);
        return hull;
      });
      kit.scene.add(instance);
      const gaps = async () => {
        for (const mesh of meshes) mesh.visible = true;
        for (const hull of hulls) hull.visible = false;
        const meshMask = await kit.mask();
        for (const mesh of meshes) mesh.visible = false;
        for (const hull of hulls) hull.visible = true;
        const hullMask = await kit.mask();
        return { gaps: hullGaps(meshMask, hullMask, size), drawn: coverage(meshMask) };
      };
      const bind = await gaps();
      assert(bind.drawn > 2000, `the toy is drawn (${bind.drawn} px)`);
      assertEquals(bind.gaps, 0, "bind pose");
      const head = meshes[0].skeleton.bones.find((bone) => bone.name === "head")!;
      head.quaternion.set(0, 0, Math.SQRT1_2, Math.SQRT1_2);
      assertEquals((await gaps()).gaps, 0, "head rolled 90°");
      for (const mesh of meshes) {
        mesh.morphTargetInfluences![mesh.morphTargetDictionary!.squash] = 1;
      }
      assertEquals((await gaps()).gaps, 0, "squash = 1");
    } finally {
      kit.dispose();
    }
  },
});
