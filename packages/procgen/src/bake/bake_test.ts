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
import type { RecipeDocument } from "../recipes/recipe_document.ts";
import { createRecipeLibrary, type RecipeLibrary } from "../recipes/recipe_library.ts";
import { resolveRecipe } from "../recipes/resolve_params.ts";
import { DEFAULT_RECIPE_SIZE } from "../recipes/run_recipe.ts";
import { SHIPPED_RECIPES } from "../recipes/shipped_presets.ts";
import { type BakeMetadata, readBakeMetadata } from "./bake_metadata.ts";
import { verifyBake } from "./bake_mesh.ts";
import { writeBakedGlb } from "./write_glb.ts";

const generators = createGeneratorRegistry(MESH_GENERATORS);
const shipped = createRecipeLibrary(SHIPPED_RECIPES);

/** Bakes a Recipe the way the bake tool does: resolveRecipe, then the Generator on its input. */
function bake(
  name: string,
  seed: number,
  library: RecipeLibrary = shipped,
  overrides: Record<string, unknown> = {},
): { glb: Uint8Array; metadata: BakeMetadata; mesh: GeneratedMesh } {
  const resolved = resolveRecipe(library, generators, name, { seed, overrides });
  const mesh = generators.run<GeneratedMesh>(resolved.generator, seed, resolved.params, {
    size: DEFAULT_RECIPE_SIZE,
    avoid: [],
    recipes: resolved.recipes,
  });
  const metadata: BakeMetadata = {
    recipe: name,
    generator: resolved.generator,
    generatorVersion: resolved.generatorVersion,
    seed,
    params: resolved.params,
    recipes: library.closure(name, { generators, overrides }),
    meshHash: hashGeneratedMesh(mesh),
    procgenVersion: "0.0.0",
  };
  return { glb: writeBakedGlb(mesh, metadata), metadata, mesh };
}

/** A single-Generator Recipe document extending `base`. */
function extending(name: string, base: string, params: Record<string, unknown>): RecipeDocument {
  const parent = SHIPPED_RECIPES.find((recipe) => recipe.name === base)!;
  return { ...parent, name, doc: `Test: ${name}.`, extends: base, params };
}

Deno.test("baked GLBs regenerate identically (house.cottage, tree.round-oak)", () => {
  for (const name of ["house.cottage", "tree.round-oak"]) {
    const { glb, metadata } = bake(name, 1234);
    assertEquals(readBakeMetadata(glb), JSON.parse(JSON.stringify(metadata)));
    const result = verifyBake(glb, generators);
    assert(result.ok, `${name}: ${result.expected} != ${result.actual}`);
  }
});

Deno.test("a building whose Kit Set samples ranges regenerates identically", () => {
  const library = createRecipeLibrary([
    ...SHIPPED_RECIPES,
    extending("kit.ranged", "kit.cottage", { thickness: [0.12, 0.3], bevel: [0.02, 0.08] }),
    extending("house.ranged", "house.cottage", { kit: "kit.ranged" }),
  ]);
  const hashes = new Set<string>();
  for (const seed of [1, 2, 3]) {
    const { glb, metadata } = bake("house.ranged", seed, library);
    assertEquals(metadata.recipes.map((recipe) => recipe.name), [
      "house.cottage",
      "house.ranged",
      "kit.cottage",
      "kit.ranged",
    ]);
    const result = verifyBake(glb, generators);
    assert(result.ok, `seed ${seed}: ${result.expected} != ${result.actual}`);
    hashes.add(result.actual);
  }
  assertEquals(hashes.size, 3, "the sampled Kit Set ranges vary with the seed");
});

Deno.test("bakes whose Kit Set comes from the Generator default or an override regenerate", () => {
  const cottage = SHIPPED_RECIPES.find((recipe) => recipe.name === "house.cottage")!;
  const { kit: _kit, ...params } = cottage.params;
  const library = createRecipeLibrary([
    ...SHIPPED_RECIPES,
    { ...cottage, name: "house.default-kit", params: { ...params, floors: 2 } },
  ]);
  const cases = [
    { name: "house.default-kit", overrides: {}, kit: "kit.cottage" },
    { name: "house.cottage", overrides: { kit: "kit.hedge" }, kit: "kit.hedge" },
  ];
  for (const { name, overrides, kit } of cases) {
    const { glb, metadata } = bake(name, 11, library, overrides);
    assertEquals(metadata.params.kit, kit);
    assert(metadata.recipes.some((recipe) => recipe.name === kit), `${name}: ${kit} is baked in`);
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
  const otherVersion = metadata.generatorVersion + 1;
  tae7914(() =>
    verifyBake(writeBakedGlb(mesh, { ...metadata, generatorVersion: otherVersion }), generators)
  );
});
