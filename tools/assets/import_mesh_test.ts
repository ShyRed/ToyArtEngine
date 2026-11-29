/**
 * Mesh import (AST-08, M04 §11.2 step 4, §11.3): MeshMeta of the generated toy, Meshopt and
 * quantization in the output, Draco sources decoded and re-encoded, `compression: "keep"` copies,
 * embedded PNGs become KTX2 (`KHR_texture_basisu`), and the output is deterministic.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { NodeIO } from "@gltf-transform/core";
import { encodePng } from "../visual/png_encode.ts";
import { DEFAULT_MESH_IMPORT, importMesh, resolveMeshSettings } from "./import_mesh.ts";
import { glbJson } from "./test_fixtures.ts";
import { toyGlb } from "./toys/generate_toys.ts";
import { feltRugModel, toyCrateModel } from "./toys/prop_models.ts";
import { buildToyDocument } from "./toys/toy_document.ts";
import { feltDotsImage } from "./toys/toy_textures.ts";
import { windupToyModel } from "./toys/windup_toy_model.ts";

const extensionsOf = (bytes: Uint8Array) => (glbJson(bytes).extensionsUsed ?? []) as string[];

Deno.test("the generated toy's MeshMeta carries bones, clip durations, morphs and materials", async () => {
  const raw = await toyGlb(windupToyModel("char-windup-toy", false));
  const { meta, bytes } = await importMesh(raw, "source/char-windup-toy.glb", DEFAULT_MESH_IMPORT);
  assertEquals(meta.skinned, true);
  assertEquals(meta.bones, ["root", "hips", "head", "key", "foot-l", "foot-r"]);
  assertEquals(meta.clips, {
    idle: { durationS: 2 },
    walk: { durationS: 1 },
    run: { durationS: 0.6 },
    "jump-air": { durationS: 0.6 },
    fall: { durationS: 0.8 },
    land: { durationS: 0.3 },
  });
  assertEquals(meta.morphs, ["squash", "eyes-closed"]);
  assertEquals(meta.materials, [
    { name: "vinyl_body", family: "vinyl", color: "hero-primary", map: false },
    { name: "paintedMetal_key", family: "paintedMetal", color: "collectible", map: false },
    { name: "vinyl_eyes", family: "vinyl", color: "ink", map: false },
  ]);
  assert(meta.triangles > 5_800 && meta.triangles < 6_400, String(meta.triangles));
  assertEquals(meta.bounds.min.y, 0);
  assertEquals(meta.bounds.max.y, 1);
  const used = extensionsOf(bytes);
  assert(used.includes("EXT_meshopt_compression") && used.includes("KHR_mesh_quantization"));
  assert(bytes.length < raw.length / 3, `${bytes.length} of ${raw.length}`);
});

Deno.test("mesh import is deterministic", async () => {
  const raw = await toyGlb(windupToyModel("char-windup-toy", false));
  const a = await importMesh(raw, "a.glb", DEFAULT_MESH_IMPORT);
  const b = await importMesh(raw, "a.glb", DEFAULT_MESH_IMPORT);
  assertEquals(a.bytes, b.bytes);
});

Deno.test("Draco sources decode and re-encode with Meshopt; keep copies the bytes", async () => {
  const draco = await toyGlb(toyCrateModel("prop-draco-crate"), true);
  assert(extensionsOf(draco).includes("KHR_draco_mesh_compression"));
  const meshopt = await importMesh(draco, "source/prop-draco-crate.glb", DEFAULT_MESH_IMPORT);
  const used = extensionsOf(meshopt.bytes);
  assert(!used.includes("KHR_draco_mesh_compression"), used.join());
  assert(used.includes("EXT_meshopt_compression"), used.join());
  const kept = await importMesh(
    draco,
    "source/prop-draco-crate.glb",
    resolveMeshSettings({ compression: "keep" }),
  );
  assertEquals(kept.bytes, draco);
  assertEquals(kept.meta.materials[0].family, "wood");
  assert(Math.abs(kept.meta.bounds.max.x - 0.4) < 1e-3);
});

Deno.test("embedded PNG base-color maps become KTX2 (KHR_texture_basisu)", async () => {
  const document = buildToyDocument(toyCrateModel("prop-crate"));
  const texture = document.createTexture("dots").setImage(await encodePng(feltDotsImage(32)))
    .setMimeType("image/png");
  document.getRoot().listMaterials()[0].setBaseColorTexture(texture);
  const raw = await new NodeIO().writeBinary(document);
  const result = await importMesh(raw, "source/prop-crate.glb", DEFAULT_MESH_IMPORT);
  assertEquals(result.meta.materials[0].map, true);
  const json = glbJson(result.bytes);
  assert((json.extensionsRequired as string[]).includes("KHR_texture_basisu"));
  const images = json.images as { mimeType: string }[];
  assertEquals(images.map((image) => image.mimeType), ["image/ktx2"]);
  const kept = await importMesh(
    raw,
    "source/prop-crate.glb",
    resolveMeshSettings({ textures: "keep" }),
  );
  assertEquals((glbJson(kept.bytes).images as { mimeType: string }[])[0].mimeType, "image/png");
});

Deno.test("resolveMeshSettings fills defaults per key", () => {
  assertEquals(resolveMeshSettings(undefined), { compression: "meshopt", textures: "etc1s" });
  assertEquals(resolveMeshSettings({ textures: "uastc" }), {
    compression: "meshopt",
    textures: "uastc",
  });
});

Deno.test("UVs survive the import although no glTF material references a texture (model.texture binds it)", async () => {
  const raw = await toyGlb(feltRugModel());
  const attributes = (bytes: Uint8Array) =>
    (glbJson(bytes).meshes as { primitives: { attributes: Record<string, number> }[] }[])
      .flatMap((mesh) => mesh.primitives.map((primitive) => Object.keys(primitive.attributes)));
  assert(attributes(raw).every((names) => names.includes("TEXCOORD_0")), "the source has UVs");
  const { bytes } = await importMesh(raw, "source/prop-felt-rug.glb", DEFAULT_MESH_IMPORT);
  for (const names of attributes(bytes)) assert(names.includes("TEXCOORD_0"), names.join());
});
