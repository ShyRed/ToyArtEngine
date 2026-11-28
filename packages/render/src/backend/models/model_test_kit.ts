/**
 * Test-only (never imported by `mod.ts`): the wind-up toy render fixture (D1's importer output,
 * `packages/render/testdata/char-windup-toy.meshopt.glb`, Meshopt + quantized, three skinned
 * primitives sharing one skeleton, morphs `squash` and `eyes-closed`) loaded through the real
 * `mesh` loader steps with the real `three/webgpu` module (no GPU needed), plus its raw source.
 *
 * @module
 */

import type { AssetManifestEntry, MeshMeta } from "@toyart/assets";
import { GltfAddons } from "../assets/load_gltf_addons.ts";
import { buildModelAsset } from "../assets/mesh_loader.ts";
import type { LoadedModelAsset } from "../assets/model_asset.ts";
import type { ThreeModule } from "../three_types.ts";
import type { ModelBounds } from "./bind_position.ts";

/** The real `three/webgpu` module. */
export const three = (await import("three/webgpu")) as unknown as ThreeModule;

/** The importer output of the toy. */
export const FIXTURE_URL = new URL(
  "../../../testdata/char-windup-toy.meshopt.glb",
  import.meta.url,
);
/** The raw (uncompressed, unquantized) source GLB of the toy. */
export const RAW_FIXTURE_URL = new URL("../../../testdata/char-windup-toy.glb", import.meta.url);

/** The toy's manifest metadata (what the importer writes for it). */
export function fixtureMeta(bounds: ModelBounds): MeshMeta {
  return {
    bounds: {
      min: { x: bounds.min.x, y: bounds.min.y, z: bounds.min.z },
      max: { x: bounds.max.x, y: bounds.max.y, z: bounds.max.z },
    },
    triangles: 6088,
    skinned: true,
    bones: ["root", "hips", "head", "key", "foot-l", "foot-r"],
    clips: {
      idle: { durationS: 2 },
      walk: { durationS: 1 },
      run: { durationS: 0.6 },
      "jump-air": { durationS: 0.6 },
      fall: { durationS: 0.8 },
      land: { durationS: 0.3 },
    },
    morphs: ["squash", "eyes-closed"],
    materials: [
      { name: "vinyl_body", family: "vinyl", color: "hero-primary", map: false },
      { name: "paintedMetal_key", family: "paintedMetal", color: "collectible", map: false },
      { name: "vinyl_eyes", family: "vinyl", color: "ink", map: false },
    ],
  };
}

/** A manifest entry for the toy (hash and size are placeholders: tests turn hash checks off). */
export function fixtureEntry(bounds: ModelBounds): AssetManifestEntry {
  return {
    type: "mesh",
    file: "imported/mesh.char-windup-toy.glb",
    hash: `sha256-${"0".repeat(64)}`,
    size: 1,
    deps: [],
    meta: fixtureMeta(bounds),
  };
}

/** Root-space positions of every mesh of a parsed glTF scene (raw source: meters). */
export async function rawFixturePositions(): Promise<Float32Array[]> {
  const gltf = await new GltfAddons().parse(
    (await Deno.readFile(RAW_FIXTURE_URL)).buffer as ArrayBuffer,
    null,
  );
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const lists: Float32Array[] = [];
  scene.traverse((object) => {
    const mesh = object as unknown as {
      isMesh?: true;
      geometry: {
        attributes: Record<
          string,
          {
            count: number;
            getX(i: number): number;
            getY(i: number): number;
            getZ(i: number): number;
          }
        >;
      };
      matrixWorld: { elements: ArrayLike<number> };
    };
    if (mesh.isMesh !== true) return;
    const position = mesh.geometry.attributes.position;
    const e = mesh.matrixWorld.elements;
    const out = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      out[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      out[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      out[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    lists.push(out);
  });
  return lists;
}

/** The bounds of the raw source positions (what the importer writes as `meta.bounds`). */
export async function rawFixtureBounds(): Promise<ModelBounds> {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const list of await rawFixturePositions()) {
    for (let i = 0; i < list.length; i += 3) {
      min.x = Math.min(min.x, list[i]);
      min.y = Math.min(min.y, list[i + 1]);
      min.z = Math.min(min.z, list[i + 2]);
      max.x = Math.max(max.x, list[i]);
      max.y = Math.max(max.y, list[i + 1]);
      max.z = Math.max(max.z, list[i + 2]);
    }
  }
  return { min, max };
}

/** The fixture bytes. */
export async function fixtureBytes(): Promise<ArrayBuffer> {
  return (await Deno.readFile(FIXTURE_URL)).buffer as ArrayBuffer;
}

/** The toy as the `mesh` loader returns it (real GLTFLoader + MeshoptDecoder). */
export async function loadFixtureAsset(): Promise<LoadedModelAsset> {
  const addons = new GltfAddons();
  const gltf = await addons.parse(await fixtureBytes(), null);
  return await buildModelAsset(three, gltf, fixtureEntry(await rawFixtureBounds()), addons);
}
