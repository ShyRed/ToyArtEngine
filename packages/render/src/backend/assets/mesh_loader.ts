/**
 * The `mesh` Asset loader (AST-03, M04 §12.2): GLB bytes → {@link LoadedModelAsset}. Parses with
 * `GLTFLoader` and the decoders the file needs (`load_gltf_addons.ts`), then once per Asset, in this
 * order: (1) de-interleaves every morph attribute, (2) adds the smoothed `outlineNormal` (read
 * through `getX/Y/Z`), (3) adds `toyBindPosition` from the manifest bounds. Records each mesh's glTF
 * material index (and embedded map index) in `userData`, so instances key their toy materials by the
 * manifest's `meta.materials`.
 *
 * @module
 */

import {
  type AssetLoader,
  type AssetManifestEntry,
  assetsErrors,
  type MeshMeta,
} from "@toyart/assets";
import { addBindPositions } from "../models/bind_position.ts";
import { addOutlineNormals } from "../outline/smooth_normals.ts";
import type { ThreeModule } from "../three_types.ts";
import {
  type AnimationClip,
  type AnyAttribute,
  type Gltf,
  isModelMesh,
  isSkinnedMesh,
  type ModelGeometry,
  type ModelMesh,
  type SkinnedMesh,
  type TraversableObject,
} from "../three_types_skinning.ts";
import type { GltfAddons } from "./load_gltf_addons.ts";
import { type LoadedModelAsset, MAP_INDEX_KEY, MATERIAL_INDEX_KEY } from "./model_asset.ts";
import { deinterleaveMorphAttributes } from "./morph_attributes.ts";

/** What render loaders need from the running backend (null before start). */
export interface RenderAssetContext {
  readonly three: ThreeModule;
  /** The `WebGPURenderer` (KTX2 `detectSupport`). */
  readonly renderer: unknown;
  /**
   * Since M18 (AST-18, §11): the current Quality Preset's `textureMipSkip`, read by the `texture`
   * loader at load time. Absent = 0.
   */
  readonly textureMipSkip?: number;
}

/** Reads the backend's context at load time (loaders can be registered before start). */
export type RenderAssetContextSource = () => RenderAssetContext | null;

/** The `mesh` loader of one registry. */
export function createMeshLoader(
  context: RenderAssetContextSource,
  addons: GltfAddons,
): AssetLoader<LoadedModelAsset> {
  return {
    type: "mesh",
    async load(entry, bytes, ctx) {
      const current = context();
      if (current === null) {
        throw assetsErrors.assetLoadFailed({
          id: ctx.id,
          file: entry.file,
          cause: "the renderer is not started (mesh Assets load after renderer init)",
        });
      }
      const gltf = await addons.parse(bytes, current.renderer);
      const asset = await buildModelAsset(current.three, gltf, entry, addons);
      return { value: asset, gpuBytes: asset.gpuBytes };
    },
    dispose(asset) {
      disposeModelAsset(asset);
    },
  };
}

/** Turns a parsed glTF into a model Asset (the per-Asset steps of the module doc). */
export async function buildModelAsset(
  three: ThreeModule,
  gltf: Gltf,
  entry: AssetManifestEntry,
  addons: GltfAddons,
): Promise<LoadedModelAsset> {
  const scene = gltf.scene;
  const meta = entry.meta as Partial<MeshMeta> | undefined;
  deinterleaveMorphAttributes(three, scene);
  const meshes = meshesOf(scene);
  const outlined = new Set<ModelGeometry>();
  for (const mesh of meshes) {
    recordMaterialIndices(gltf, mesh);
    if (outlined.has(mesh.geometry)) continue;
    outlined.add(mesh.geometry);
    addOutlineNormals(three, mesh.geometry);
  }
  const bounds = addBindPositions(three, scene, meta?.bounds);
  const skinnedMeshes = meshes.filter(isSkinnedMesh) as SkinnedMesh[];
  const skinned = skinnedMeshes.length > 0;
  const clone = skinned ? await addons.skeletonClone() : null;
  const clips = new Map<string, AnimationClip>();
  for (const clip of gltf.animations) clips.set(clip.name, clip);
  return {
    scene,
    skinned,
    clips,
    boneNames: skinned ? skinnedMeshes[0].skeleton.bones.map((bone) => bone.name) : [],
    morphNames: meta?.morphs ?? morphNamesOf(meshes),
    bounds: {
      min: { x: bounds.min.x, y: bounds.min.y, z: bounds.min.z },
      max: { x: bounds.max.x, y: bounds.max.y, z: bounds.max.z },
    },
    materials: meta?.materials ?? [],
    gpuBytes: gpuBytesOf(meshes),
    instantiate: () => (clone === null ? scene.clone() : clone(scene) as TraversableObject),
  };
}

/** Frees the geometries, the original materials and their textures of a model Asset. */
export function disposeModelAsset(asset: LoadedModelAsset): void {
  for (const mesh of meshesOf(asset.scene as TraversableObject)) {
    mesh.geometry.dispose();
    const material = mesh.material as { map?: { dispose(): void } | null; dispose(): void };
    material.map?.dispose();
    material.dispose();
  }
}

/** Every mesh under `root`, in traversal order. */
export function meshesOf(root: TraversableObject): ModelMesh[] {
  const meshes: ModelMesh[] = [];
  root.traverse((object) => {
    if (isModelMesh(object)) meshes.push(object);
  });
  return meshes;
}

function recordMaterialIndices(gltf: Gltf, mesh: ModelMesh): void {
  const material = mesh.material as { map?: object | null };
  const materialIndex = gltf.parser.associations.get(mesh.material)?.materials;
  if (materialIndex !== undefined) mesh.userData[MATERIAL_INDEX_KEY] = materialIndex;
  const map = material.map;
  if (map === undefined || map === null) return;
  const textureIndex = gltf.parser.associations.get(map)?.textures;
  if (textureIndex !== undefined) mesh.userData[MAP_INDEX_KEY] = textureIndex;
}

function morphNamesOf(meshes: readonly ModelMesh[]): string[] {
  const names = new Set<string>();
  for (const mesh of meshes) {
    for (const name of Object.keys(mesh.morphTargetDictionary ?? {})) names.add(name);
  }
  return [...names];
}

/** Attribute, index and embedded texture bytes; shared buffers are counted once. */
function gpuBytesOf(meshes: readonly ModelMesh[]): number {
  const arrays = new Set<ArrayBufferView>();
  let textureBytes = 0;
  const add = (attribute: AnyAttribute | null) => {
    const array = attribute?.array ?? attribute?.data?.array;
    if (array !== undefined) arrays.add(array);
  };
  const textures = new Set<object>();
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    for (const attribute of Object.values(geometry.attributes)) add(attribute);
    for (const list of Object.values(geometry.morphAttributes)) list.forEach(add);
    add(geometry.index);
    const map = (mesh.material as { map?: { image?: { width: number; height: number } } }).map;
    if (map?.image !== undefined && !textures.has(map)) {
      textures.add(map);
      textureBytes += Math.ceil(map.image.width * map.image.height * 4 * 4 / 3);
    }
  }
  let bytes = textureBytes;
  for (const array of arrays) bytes += array.byteLength;
  return bytes;
}
