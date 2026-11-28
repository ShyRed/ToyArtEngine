/**
 * The `mesh` loader (AST-03, M04 §12.2) on the Meshopt render fixture in Deno: morph attributes are
 * plain `BufferAttribute`s after load with the same array type and `normalized` flag, every
 * geometry has `outlineNormal` and `toyBindPosition`, and the Asset value carries the skin, clips,
 * bones, morph names, bounds and the glTF material indices instances key their materials by.
 *
 * @module
 */

import { assert, assertEquals, assertInstanceOf, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { meshesOf } from "./mesh_loader.ts";
import { createMeshLoader } from "./mesh_loader.ts";
import { GltfAddons } from "./load_gltf_addons.ts";
import { gltfExtensionsUsed } from "./glb_extensions.ts";
import { MATERIAL_INDEX_KEY } from "./model_asset.ts";
import { deinterleaveAttribute } from "./morph_attributes.ts";
import {
  fixtureBytes,
  fixtureEntry,
  loadFixtureAsset,
  rawFixtureBounds,
  three,
} from "../models/model_test_kit.ts";
import type { AnyAttribute, TraversableObject } from "../three_types_skinning.ts";

Deno.test("the fixture is the Meshopt importer output (EXT_meshopt_compression, quantized)", async () => {
  const used = gltfExtensionsUsed(await fixtureBytes());
  assert(used.includes("EXT_meshopt_compression"), used.join());
  assert(used.includes("KHR_mesh_quantization"), used.join());
});

Deno.test("mesh loader: morph attributes become plain BufferAttributes of the same type and normalized flag", async () => {
  const raw = await new GltfAddons().parse(await fixtureBytes(), null);
  const before = meshesOf(raw.scene)[0].geometry.morphAttributes.position[0];
  assertEquals(before.isInterleavedBufferAttribute, true, "the importer output is interleaved");
  const asset = await loadFixtureAsset();
  const meshes = meshesOf(asset.scene as TraversableObject);
  assertEquals(meshes.length, 3);
  for (const mesh of meshes) {
    const morphs = mesh.geometry.morphAttributes.position;
    assertEquals(morphs.length, 2);
    for (const attribute of morphs) {
      assert(attribute.isInterleavedBufferAttribute !== true);
      assertInstanceOf(attribute.array, Int16Array);
      assertEquals(attribute.normalized, true);
      assertEquals(attribute.itemSize, 3);
    }
    assert(mesh.geometry.hasAttribute("outlineNormal"));
    assert(mesh.geometry.hasAttribute("toyBindPosition"));
    assertEquals(typeof mesh.userData[MATERIAL_INDEX_KEY], "number");
  }
});

Deno.test("deinterleaveAttribute copies every component and keeps its values", async () => {
  const raw = await new GltfAddons().parse(await fixtureBytes(), null);
  const source = meshesOf(raw.scene)[0].geometry.morphAttributes.position[0] as AnyAttribute;
  const copy = deinterleaveAttribute(three, source);
  assertEquals(copy.count, source.count);
  for (let i = 0; i < source.count; i += 97) {
    for (let k = 0; k < 3; k++) assertEquals(copy.getComponent(i, k), source.getComponent(i, k));
  }
});

Deno.test("mesh loader value: skin, clips, bones, morphs, bounds, materials and gpuBytes", async () => {
  const asset = await loadFixtureAsset();
  const bounds = await rawFixtureBounds();
  assertEquals(asset.skinned, true);
  assertEquals(asset.boneNames, ["root", "hips", "head", "key", "foot-l", "foot-r"]);
  assertEquals([...asset.clips.keys()].sort(), ["fall", "idle", "jump-air", "land", "run", "walk"]);
  assertEquals(asset.morphNames, ["squash", "eyes-closed"]);
  assertEquals(asset.bounds.min.y, bounds.min.y);
  assertEquals(asset.materials.map((m) => m.family), ["vinyl", "paintedMetal", "vinyl"]);
  assert(asset.gpuBytes > 10_000, `${asset.gpuBytes}`);
  const first = asset.instantiate();
  const second = asset.instantiate();
  assert(first !== second && first !== asset.scene, "one clone per instance");
});

Deno.test("mesh loader before renderer start fails with TAE7003", async () => {
  const loader = createMeshLoader(() => null, new GltfAddons());
  const entry = fixtureEntry(await rawFixtureBounds());
  const error = await assertRejects(() =>
    loader.load(entry, new ArrayBuffer(0), {
      id: "mesh.char-windup-toy",
      acquire: () => {
        throw new Error("unused");
      },
      log: console as never,
    })
  );
  assert(isToyArtError(error, "TAE7003"));
});
