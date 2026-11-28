/**
 * The procedural toy generator (M04 §11.6): same input → same bytes; the committed sources are up
 * to date (`assets:generate --check`); after an in-memory import three's GLTFLoader + MeshoptDecoder
 * sees one skinned mesh node whose primitives share one Skeleton, the asset-authoring clips and the
 * morph targets on every primitive; the felt dots use palette colors only.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { dioramaPreset } from "@toyart/style";
import { sha256 } from "../content_files.ts";
import { DEFAULT_MESH_IMPORT, importMesh } from "../import_mesh.ts";
import { generateToys, REPOSITORY_ROOT, toyGlb, writeToys } from "./generate_toys.ts";
import { feltDotsImage } from "./toy_textures.ts";
import { windupMouseModel } from "./windup_mouse_model.ts";
import { windupToyModel } from "./windup_toy_model.ts";

/** The parts of three objects the checks read (three ships no type declarations to Deno here). */
interface LoadedMesh {
  readonly isSkinnedMesh?: boolean;
  readonly parent: unknown;
  readonly skeleton: { readonly bones: readonly { readonly name: string }[] };
  readonly morphTargetDictionary?: Record<string, number>;
}
interface LoadedGltf {
  readonly scene: { traverse(visit: (object: LoadedMesh) => void): void };
  readonly animations: readonly { readonly name: string }[];
}

/** Loads importer output with three's GLTFLoader and returns its skinned meshes and clip names. */
async function loadImported(raw: Uint8Array) {
  const { bytes } = await importMesh(raw, "char.glb", DEFAULT_MESH_IMPORT);
  await MeshoptDecoder.ready;
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const gltf: LoadedGltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(
    buffer as ArrayBuffer,
    "",
  );
  const skinned: LoadedMesh[] = [];
  gltf.scene.traverse((object) => {
    if (object.isSkinnedMesh === true) skinned.push(object);
  });
  return { skinned, clips: gltf.animations.map((clip) => clip.name) };
}

Deno.test("generating twice gives the same bytes", async () => {
  const first = await generateToys();
  const second = await generateToys();
  assertEquals(first.map((f) => f.path), second.map((f) => f.path));
  for (let i = 0; i < first.length; i++) {
    assertEquals(await sha256(first[i].bytes), await sha256(second[i].bytes), first[i].path);
  }
});

Deno.test("assets:generate --check: the committed sources equal the generator's output", async () => {
  assertEquals(await writeToys(REPOSITORY_ROOT, true), []);
});

Deno.test("the wind-up toy loads as three SkinnedMeshes sharing one Skeleton, with clips and morphs", async () => {
  const { skinned, clips } = await loadImported(
    await toyGlb(windupToyModel("char-windup-toy", false)),
  );
  assertEquals(skinned.length, 3);
  assert(skinned.every((mesh) => mesh.skeleton === skinned[0].skeleton));
  assertEquals(new Set(skinned.map((mesh) => mesh.parent)).size, 1);
  assertEquals(skinned[0].skeleton.bones.map((bone) => bone.name), [
    "root",
    "hips",
    "head",
    "key",
    "foot-l",
    "foot-r",
  ]);
  assertEquals(clips, ["idle", "walk", "run", "jump-air", "fall", "land"]);
  for (const mesh of skinned) {
    assertEquals(mesh.morphTargetDictionary, { squash: 0, "eyes-closed": 1 });
  }
});

Deno.test("the demo Player adds jump-start, hurt, victory and fidget-1", async () => {
  const { clips } = await loadImported(await toyGlb(windupToyModel("char-windup-player", true)));
  assertEquals(clips, [
    "idle",
    "walk",
    "run",
    "jump-air",
    "fall",
    "land",
    "jump-start",
    "hurt",
    "victory",
    "fidget-1",
  ]);
});

Deno.test("the wind-up mouse has ears, tail, wheels, four clips and eyes-closed", async () => {
  const { skinned, clips } = await loadImported(await toyGlb(windupMouseModel()));
  assertEquals(skinned.length, 4);
  assert(skinned.every((mesh) => mesh.skeleton === skinned[0].skeleton));
  const bones = skinned[0].skeleton.bones.map((bone) => bone.name);
  for (const name of ["root", "hips", "head", "key", "ear-l", "ear-r", "tail-1", "tail-2"]) {
    assert(bones.includes(name), name);
  }
  assertEquals(clips, ["idle", "walk", "run", "hurt"]);
  for (const mesh of skinned) assertEquals(mesh.morphTargetDictionary, { "eyes-closed": 0 });
});

Deno.test("felt dots are 256² and use palette colors only", () => {
  const image = feltDotsImage(256);
  assertEquals([image.width, image.height], [256, 256]);
  const palette = new Set(
    Object.values(dioramaPreset.palette.slots as Record<string, string>).map((hex) =>
      hex.toLowerCase()
    ),
  );
  const seen = new Set<string>();
  for (let i = 0; i < image.rgba.length; i += 4) {
    const hex = `#${
      Array.from(image.rgba.subarray(i, i + 3), (b) => b.toString(16).padStart(2, "0")).join("")
    }`;
    seen.add(hex);
    assertEquals(image.rgba[i + 3], 255);
  }
  for (const hex of seen) assert(palette.has(hex), hex);
  assert(seen.size >= 4, [...seen].join());
});
