/**
 * Model instances (REN-28, M04 §12.3, §12.5): one per drawn `model` Entity. The instance is
 * `SkeletonUtils.clone(asset.scene)` for skinned Assets (fresh bones, shared geometry) and
 * `scene.clone()` for static ones; `SkeletonUtils.clone` gives each skinned primitive its own
 * `Skeleton` over the same fresh bones, so the primitives are re-bound to the first one's skeleton
 * (one `Skeleton` per instance, M04 §11.6). Every imported material is replaced by a toy material keyed by
 *
 *   family = styleOverride.family ?? model.family ?? meta.family
 *   colorRef = styleOverride.tint ?? model.color ?? meta.color
 *   kind = "solidTextured" when model.texture is set or meta.map is true, else "solid"
 *   map = the texture Asset ID, or "<meshId>#<textureIndex>" for an embedded map, else ""
 *
 * (`meta` = the manifest's `meta.materials[i]` for the primitive's glTF material `i`), and every
 * primitive gets its own outline hull target (a skinned primitive's hull is a `SkinnedMesh` bound to
 * the shared skeleton, `skinned_hulls.ts`).
 *
 * Since M13 (REN-19, §10.2): nodes named `<name>_LOD1`/`<name>_LOD2` are LOD levels of their
 * sibling `<name>`; the instance starts at level 0 (LOD nodes hidden) and `lod/model_lod.ts`
 * switches levels per Frame.
 *
 * @module
 */

import type { Texture } from "../three_types.ts";
import { type MaterialKeyParts, roleClassOf } from "../../materials/material_key.ts";
import { type LoadedModelAsset, MAP_INDEX_KEY, MATERIAL_INDEX_KEY } from "../assets/model_asset.ts";
import { meshesOf } from "../assets/mesh_loader.ts";
import type { ToyMaterialEntry, ToyMaterials } from "../materials/toy_materials.ts";
import type { Hulls, HullTarget } from "../outline/hull_meshes.ts";
import { isSkinnedMesh, type ModelMesh, type TraversableObject } from "../three_types_skinning.ts";
import { materialFamilyOf, type ModelStyle } from "./model_slot.ts";
import { createLodState, type LodNode, type LodState } from "../../lod/lod_groups.ts";

/** A hull target whose role, policy and material change with the slot's style. */
export type MutableHullTarget = { -readonly [K in keyof HullTarget]: HullTarget[K] };

/** One primitive (mesh) of an instance. */
export interface ModelPrimitive {
  readonly mesh: ModelMesh;
  /** The glTF material index (-1 when unknown). */
  readonly materialIndex: number;
  /** The embedded base color map of the imported material (null without one). */
  readonly embeddedMap: Texture | null;
  readonly embeddedMapIndex: number;
  materialEntry: ToyMaterialEntry;
  readonly hull: MutableHullTarget;
}

/** A drawn model instance. */
export interface ModelInstance {
  readonly asset: LoadedModelAsset;
  readonly assetId: string;
  readonly root: TraversableObject;
  readonly primitives: readonly ModelPrimitive[];
  readonly skinned: boolean;
  /** Since M13: the imported LOD groups and the level drawn (no groups: never switches). */
  readonly lod: LodState;
}

/** What instances are built with: the backend's materials and hulls, and hull target ids. */
export interface ModelInstanceContext {
  readonly materials: ToyMaterials;
  readonly hulls: Hulls;
  /** A new unique (negative) hull target id. */
  nextHullId(): number;
}

/** The base color map a model draws with: `model.texture` (ID and loaded texture), or none. */
export interface ModelTexture {
  readonly id: string;
  readonly texture: Texture;
}

/** Builds an instance of `asset` with toy materials and hull targets. */
export function createModelInstance(
  ctx: ModelInstanceContext,
  asset: LoadedModelAsset,
  assetId: string,
  style: Readonly<ModelStyle>,
  texture: ModelTexture | null,
): ModelInstance {
  const root = asset.instantiate();
  const primitives: ModelPrimitive[] = [];
  const meshes = meshesOf(root);
  shareSkeleton(meshes);
  for (const mesh of meshes) {
    const materialIndex = numberOr(mesh.userData[MATERIAL_INDEX_KEY], -1);
    const embeddedMapIndex = numberOr(mesh.userData[MAP_INDEX_KEY], -1);
    const embeddedMap = (mesh.material as { map?: Texture | null }).map ?? null;
    const primitive: ModelPrimitive = {
      mesh,
      materialIndex,
      embeddedMap,
      embeddedMapIndex,
      materialEntry: undefined as unknown as ToyMaterialEntry,
      hull: {
        id: ctx.nextHullId(),
        object: mesh,
        role: style.role,
        outline: style.outline,
        materialEntry: undefined,
      },
    };
    primitive.materialEntry = acquirePrimitiveMaterial(
      ctx,
      asset,
      assetId,
      primitive,
      style,
      texture,
    );
    mesh.material = primitive.materialEntry.handle.material;
    mesh.castShadow = style.castShadow;
    mesh.receiveShadow = style.receiveShadow;
    primitive.hull.materialEntry = primitive.materialEntry;
    ctx.hulls.update(primitive.hull);
    primitives.push(primitive);
  }
  const lod = createLodState(root as unknown as LodNode);
  return { asset, assetId, root, primitives, skinned: asset.skinned, lod };
}

/** Re-keys every primitive's material and hull after a style change (a new render object). */
export function restyleModelInstance(
  ctx: ModelInstanceContext,
  instance: ModelInstance,
  style: Readonly<ModelStyle>,
  texture: ModelTexture | null,
): void {
  for (const primitive of instance.primitives) {
    const previous = primitive.materialEntry;
    const next = acquirePrimitiveMaterial(
      ctx,
      instance.asset,
      instance.assetId,
      primitive,
      style,
      texture,
    );
    primitive.materialEntry = next;
    primitive.mesh.material = next.handle.material;
    ctx.materials.release(previous.handle.material);
    primitive.hull.role = style.role;
    primitive.hull.outline = style.outline;
    primitive.hull.materialEntry = next;
    ctx.hulls.update(primitive.hull);
  }
}

/** Writes the cast/receive shadow flags of every primitive (per Frame; no render object change). */
export function applyModelShadows(instance: ModelInstance, style: Readonly<ModelStyle>): void {
  for (const primitive of instance.primitives) {
    primitive.mesh.castShadow = style.castShadow;
    primitive.mesh.receiveShadow = style.receiveShadow;
  }
}

/** Removes the instance from its parent and gives back its materials and hulls. */
export function releaseModelInstance(ctx: ModelInstanceContext, instance: ModelInstance): void {
  for (const primitive of instance.primitives) {
    ctx.hulls.remove(primitive.hull);
    ctx.materials.release(primitive.materialEntry.handle.material);
  }
  instance.root.removeFromParent();
}

/** The material key parts of one primitive, and the map texture it needs (see the module doc). */
export function primitiveMaterialParts(
  asset: LoadedModelAsset,
  assetId: string,
  primitive: Pick<ModelPrimitive, "materialIndex" | "embeddedMap" | "embeddedMapIndex">,
  style: Readonly<ModelStyle>,
  texture: ModelTexture | null,
): { readonly parts: MaterialKeyParts; readonly map: Texture | null } {
  const meta = asset.materials[primitive.materialIndex];
  let map: Texture | null = null;
  let mapKey = "";
  if (texture !== null) {
    map = texture.texture;
    mapKey = texture.id;
  } else if (meta?.map === true && primitive.embeddedMap !== null) {
    map = primitive.embeddedMap;
    mapKey = `${assetId}#${primitive.embeddedMapIndex}`;
  }
  return {
    parts: {
      family: style.family ?? materialFamilyOf(meta?.family),
      colorRef: style.color ?? meta?.color ?? "cream",
      roleClass: roleClassOf(style.role),
      parallaxLayer: style.parallaxLayer,
      rimScale: style.rimScale,
      kind: map === null ? "solid" : "solidTextured",
      map: mapKey,
    },
    map,
  };
}

function acquirePrimitiveMaterial(
  ctx: ModelInstanceContext,
  asset: LoadedModelAsset,
  assetId: string,
  primitive: ModelPrimitive,
  style: Readonly<ModelStyle>,
  texture: ModelTexture | null,
): ToyMaterialEntry {
  const { parts, map } = primitiveMaterialParts(asset, assetId, primitive, style, texture);
  return ctx.materials.acquireEntry(parts, parts.kind, map);
}

/** Binds every skinned mesh whose bones equal the first skinned mesh's bones to its skeleton. */
export function shareSkeleton(meshes: readonly ModelMesh[]): void {
  const skinned = meshes.filter(isSkinnedMesh);
  if (skinned.length < 2) return;
  const shared = skinned[0].skeleton;
  for (const mesh of skinned) {
    if (mesh.skeleton === shared || !sameBones(mesh.skeleton.bones, shared.bones)) continue;
    mesh.bind(shared, mesh.bindMatrix);
  }
}

function sameBones(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((bone, index) => bone === b[index]);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" ? value : fallback;
}
