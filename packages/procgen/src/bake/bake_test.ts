/**
 * Exit criterion 7 (procgen half): a baked GLB records the Recipe, Generator Version and seed,
 * parses as glTF 2.0, and regenerates identically.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { WebIO } from "@gltf-transform/core";
import { isToyArtError } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { MESH_GENERATORS } from "../generators/mesh_generators.ts";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { presetInput, presetParams, shippedPreset } from "../recipes/preset_test_helpers.ts";
import { type BakeMetadata, readBakeMetadata } from "./bake_metadata.ts";
import { verifyBake } from "./bake_mesh.ts";
import { writeBakedGlb } from "./write_glb.ts";

const generators = createGeneratorRegistry(MESH_GENERATORS);

/** Bakes a shipped preset the way the bake tool does (ranges at their minimum). */
function bake(
  name: string,
  seed: number,
): { glb: Uint8Array; metadata: BakeMetadata; mesh: GeneratedMesh } {
  const recipe = shippedPreset(name);
  const generator = generators.get(recipe.generator!);
  const params = presetParams(recipe, "min");
  const mesh = generators.run<GeneratedMesh>(
    generator.name,
    seed,
    params,
    presetInput(generator, params, "min"),
  );
  const kit = typeof params.kit === "string" ? [shippedPreset(params.kit)] : [];
  const metadata: BakeMetadata = {
    recipe: name,
    generator: generator.name,
    generatorVersion: generator.version,
    seed,
    params,
    recipes: [recipe, ...kit],
    meshHash: hashGeneratedMesh(mesh),
    procgenVersion: "0.0.0",
  };
  return { glb: writeBakedGlb(mesh, metadata), metadata, mesh };
}

Deno.test("baked GLBs regenerate identically (house.cottage, tree.round-oak)", () => {
  for (const name of ["house.cottage", "tree.round-oak"]) {
    const { glb, metadata } = bake(name, 1234);
    assertEquals(readBakeMetadata(glb), JSON.parse(JSON.stringify(metadata)));
    const result = verifyBake(glb, generators);
    assert(result.ok, `${name}: ${result.expected} != ${result.actual}`);
  }
});

Deno.test("writeBakedGlb writes the same bytes for the same input", () => {
  assertEquals(bake("rock.boulder", 5).glb, bake("rock.boulder", 5).glb);
});

Deno.test("the GLB parses as glTF 2.0 with one primitive per family and slot", async () => {
  const { glb, mesh } = bake("tree.round-oak", 9);
  const document = await new WebIO().readBinary(glb);
  const root = document.getRoot();
  const primitives = root.listMeshes()[0].listPrimitives();
  const expected = mesh.parts.reduce((sum, part) => sum + part.slots.length, 0);
  assertEquals(primitives.length, expected);
  for (const primitive of primitives) {
    for (const semantic of ["POSITION", "NORMAL", "TEXCOORD_0", "COLOR_0"]) {
      assert(primitive.getAttribute(semantic) !== null, semantic);
    }
    const material = primitive.getMaterial()!;
    const toyart = (material.getExtras() as { toyart: { family: string; color: string } }).toyart;
    assert(["wood", "felt"].includes(toyart.family));
    assertEquals(material.getMetallicFactor(), 0);
    assertEquals(material.getRoughnessFactor(), 1);
  }
  const triangles = primitives.reduce((sum, p) => sum + p.getIndices()!.getCount() / 3, 0);
  assertEquals(triangles, mesh.parts.reduce((sum, part) => sum + part.indices.length / 3, 0));
});

Deno.test("verifyBake reports a mesh hash that no longer matches", () => {
  const { metadata, mesh } = bake("rock.flat-stone", 3);
  const glb = writeBakedGlb(mesh, { ...metadata, meshHash: "0000000000000000" });
  const result = verifyBake(glb, generators);
  assertEquals(result.ok, false);
  assertEquals(result.expected, "0000000000000000");
});

Deno.test("readBakeMetadata fails with TAE7914 for missing or malformed metadata", () => {
  const tae7914 = (run: () => unknown) => {
    const error = assertThrows(run);
    assert(isToyArtError(error) && error.code === "TAE7914", String(error));
  };
  tae7914(() => readBakeMetadata(new Uint8Array(8)));
  const { metadata, mesh } = bake("rock.boulder", 1);
  tae7914(() => readBakeMetadata(writeBakedGlb(mesh, { ...metadata, seed: -1 })));
  tae7914(() => readBakeMetadata(writeBakedGlb(mesh, { ...metadata, meshHash: "xyz" })));
  tae7914(() => verifyBake(writeBakedGlb(mesh, { ...metadata, generatorVersion: 2 }), generators));
});
