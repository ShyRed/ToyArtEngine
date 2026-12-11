/**
 * `renderer.thumbnail` (AST-08 thumbnails part, M08 contract §14.3): a PNG data URL of a mesh Asset,
 * a Prefab, a Recipe or a Toy Figure (M22 §10) rendered alone, in a three-quarter view with the active Style's lighting and post
 * chain, {@link THUMBNAIL_SIZE_PX} px square by default.
 *
 * 1. `thumbnail_parts.ts` resolves the target into drawn parts (poses relative to its root);
 *    `thumbnail_generated.ts` does it for Recipes and Toy Figures (generated meshes).
 * 2. {@link buildThumbnail} builds derived three.js objects for them with the backend's geometry
 *    cache, toy materials, hulls and loaded mesh Assets (awaiting their handles), in one group.
 * 3. The backend captures with that group alone in the scene (every other drawn object hidden for
 *    the capture, lights kept), the group at the game camera's aim point so the light pool and the
 *    shadow fit cover it, and a temporary perspective View Override from {@link thumbnailView};
 *    then everything is restored and released. Nothing is written to Components.
 *
 * @module
 */

import type { AssetHandle, AssetRegistry } from "@toyart/assets";
import { createData, type Vec3 } from "@toyart/core";
import { Mesh as MeshComponent } from "../components/mesh.ts";
import { Model as ModelComponent } from "../components/model.ts";
import type { CapturedPixels, ViewOverride } from "../renderer.ts";
import { encodePng } from "../encode_png.ts";
import { GeometryCache, type MeshShape } from "../backend/geometry_cache.ts";
import type { ToyMaterials } from "../backend/materials/toy_materials.ts";
import type { Hulls, HullTarget } from "../backend/outline/hull_meshes.ts";
import { isLoadedModelAsset } from "../backend/assets/model_asset.ts";
import {
  createModelInstance,
  type ModelInstance,
  releaseModelInstance,
} from "../backend/models/model_instance.ts";
import { readModelStyle } from "../backend/models/model_slot.ts";
import { materialPartsOf, readSlotStyle } from "../backend/slot_style.ts";
import type { Box3, Mesh, Object3D, ThreeModule } from "../backend/three_types.ts";
import type { Entity } from "@toyart/core";
import type { ThumbnailPart } from "./thumbnail_parts.ts";
import type { GeneratedThumbnailPart } from "./thumbnail_generated.ts";
import { addGeneratedParts, type GeneratedThumbnailContext } from "./thumbnail_generated_build.ts";

/** TUNED (M08 §14.3): the default thumbnail size in px (square). */
export const THUMBNAIL_SIZE_PX = 96;
/** TUNED: the three-quarter view of thumbnails (core yaw convention; pitch below the horizon). */
export const THUMBNAIL_YAW_DEG = 35;
export const THUMBNAIL_PITCH_DEG = 28;
/** TUNED: the thumbnail camera's field of view and the margin around the bounding sphere. */
export const THUMBNAIL_FOV_DEG = 30;
export const THUMBNAIL_MARGIN = 1.15;

/** What thumbnails are built with: one backend's caches and the Game's Asset registry. */
export interface ThumbnailBuildContext {
  readonly three: ThreeModule;
  readonly geometries: GeometryCache;
  readonly materials: ToyMaterials;
  readonly hulls: Hulls;
  readonly assets: AssetRegistry | null;
  /** Since M22: what generated parts are built with (absent: generated parts are an error). */
  readonly generated?: Omit<GeneratedThumbnailContext, "three">;
}

/** A built thumbnail: the group to draw, its bounding sphere and the release of its resources. */
export interface BuiltThumbnail {
  readonly group: Object3D;
  /** Bounding sphere centre, relative to the group's origin. */
  readonly center: Vec3;
  readonly radius: number;
  /** Removes the group and gives back geometries, materials, hulls and Asset handles. */
  release(): void;
}

/** Unique negative hull target ids of thumbnail objects (never an EntityId). */
let nextHullId = -1_000_000_000;

/** Places a part's object: pose and (for toy shapes) the size scale. */
function placePart(object: Object3D, part: ThumbnailPart, size: Readonly<Vec3>): void {
  object.position.x = part.position.x;
  object.position.y = part.position.y;
  object.position.z = part.position.z;
  object.quaternion.set(part.rotation.x, part.rotation.y, part.rotation.z, part.rotation.w);
  object.scale.set(part.scale.x * size.x, part.scale.y * size.y, part.scale.z * size.z);
}

/**
 * Builds the objects of every part into one group (mesh Assets are awaited); `generated` adds the
 * generated meshes of a Recipe or Toy Figure (M22 §10).
 */
export async function buildThumbnail(
  ctx: ThumbnailBuildContext,
  parts: readonly ThumbnailPart[],
  generated: readonly GeneratedThumbnailPart[] = [],
): Promise<BuiltThumbnail> {
  const group = new ctx.three.Group();
  group.name = "editor:thumbnail";
  const releases: (() => void)[] = [];
  const instanceContext = {
    materials: ctx.materials,
    hulls: ctx.hulls,
    nextHullId: () => nextHullId--,
  };
  try {
    if (generated.length > 0) {
      if (ctx.generated === undefined) {
        throw new Error("Generated thumbnails need generated content.");
      }
      releases.push(addGeneratedParts({ three: ctx.three, ...ctx.generated }, group, generated));
    }
    for (const part of parts) {
      if (part.kind === "mesh") {
        releases.push(addMeshPart(ctx, group, part));
      } else {
        const release = await addModelPart(ctx, instanceContext, group, part);
        if (release !== null) releases.push(release);
      }
    }
  } catch (error) {
    for (const release of releases) release();
    throw error;
  }
  group.updateMatrixWorld(true);
  const { center, radius } = boundingSphereOf(group);
  return {
    group,
    center,
    radius,
    release: () => {
      group.removeFromParent();
      for (const release of releases) release();
    },
  };
}

/** A toy shape part (the mesh Component with its defaults filled). */
function addMeshPart(ctx: ThumbnailBuildContext, group: Object3D, part: ThumbnailPart): () => void {
  const mesh = createData(MeshComponent.fields, part.components.mesh as never);
  const style = readSlotStyle({ ...part.components, mesh } as unknown as Entity);
  const shape = mesh.shape as MeshShape;
  const key = GeometryCache.keyOf(shape, mesh.size, mesh.cornerRadius);
  const geometry = ctx.geometries.acquire(key, shape, mesh.size, mesh.cornerRadius);
  const entry = ctx.materials.acquireEntry(materialPartsOf(style));
  const object = new ctx.three.Mesh(geometry, entry.handle.material);
  placePart(object, part, mesh.size);
  group.add(object);
  const hull: HullTarget = {
    id: nextHullId--,
    object,
    role: style.role,
    outline: style.outline,
    materialEntry: entry,
  };
  ctx.hulls.update(hull);
  return () => {
    ctx.hulls.remove(hull);
    object.removeFromParent();
    ctx.geometries.release(geometry);
    ctx.materials.release(entry.handle.material);
  };
}

/** A glTF model part; null when the Asset is missing or not a loaded mesh. */
async function addModelPart(
  ctx: ThumbnailBuildContext,
  instanceContext: Parameters<typeof createModelInstance>[0],
  group: Object3D,
  part: ThumbnailPart,
): Promise<(() => void) | null> {
  const assets = ctx.assets;
  if (assets === null) return null;
  const model = createData(ModelComponent.fields, part.components.model as never);
  const entry = assets.entry(model.asset);
  if (entry === undefined || entry.type !== "mesh") return null;
  const handle: AssetHandle = assets.acquire(model.asset);
  try {
    await handle.ready;
  } catch {
    handle.release();
    return null;
  }
  const asset = handle.value;
  if (!isLoadedModelAsset(asset)) {
    handle.release();
    return null;
  }
  const style = readModelStyle({ ...part.components, model } as unknown as Entity);
  const instance: ModelInstance = createModelInstance(
    instanceContext,
    asset,
    model.asset,
    style,
    null,
  );
  const root = instance.root as unknown as Object3D;
  placePart(root, part, { x: 1, y: 1, z: 1 });
  group.add(root);
  return () => {
    releaseModelInstance(instanceContext, instance);
    handle.release();
  };
}

/** The bounding sphere of every mesh under `group` (geometry boxes through world matrices). */
export function boundingSphereOf(group: Object3D): { center: Vec3; radius: number } {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  const visit = (object: Object3D): void => {
    if (object.name.startsWith("hull:")) return;
    const geometry = (object as Partial<Mesh>).geometry as
      | { boundingBox: Box3 | null; computeBoundingBox(): void }
      | undefined;
    if (geometry !== undefined) {
      if (geometry.boundingBox === null) geometry.computeBoundingBox();
      const box = geometry.boundingBox;
      if (box !== null) {
        const m = object.matrixWorld.elements;
        for (let corner = 0; corner < 8; corner++) {
          const lx = corner & 1 ? box.max.x : box.min.x;
          const ly = corner & 2 ? box.max.y : box.min.y;
          const lz = corner & 4 ? box.max.z : box.min.z;
          const x = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
          const y = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
          const z = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
          min.x = Math.min(min.x, x);
          min.y = Math.min(min.y, y);
          min.z = Math.min(min.z, z);
          max.x = Math.max(max.x, x);
          max.y = Math.max(max.y, y);
          max.z = Math.max(max.z, z);
        }
      }
    }
    for (const child of object.children) visit(child);
  };
  visit(group);
  if (!Number.isFinite(min.x)) return { center: { x: 0, y: 0, z: 0 }, radius: 0.5 };
  const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
  const radius = Math.max(
    Math.hypot(max.x - center.x, max.y - center.y, max.z - center.z),
    0.05,
  );
  return { center, radius };
}

/**
 * The three-quarter View Override that frames a sphere (absolute `center`, `radius`) in a square
 * image with {@link THUMBNAIL_MARGIN}.
 */
export function thumbnailView(center: Readonly<Vec3>, radius: number): ViewOverride {
  const halfFov = (THUMBNAIL_FOV_DEG * Math.PI) / 360;
  const distance = (radius * THUMBNAIL_MARGIN) / Math.sin(halfFov);
  const yaw = (THUMBNAIL_YAW_DEG * Math.PI) / 180;
  const pitch = (THUMBNAIL_PITCH_DEG * Math.PI) / 180;
  const horizontal = Math.cos(pitch) * distance;
  return {
    position: {
      x: center.x + Math.sin(yaw) * horizontal,
      y: center.y + Math.sin(pitch) * distance,
      z: center.z + Math.cos(yaw) * horizontal,
    },
    yawDeg: THUMBNAIL_YAW_DEG,
    pitchDeg: THUMBNAIL_PITCH_DEG,
    projection: "perspective",
    fovDeg: THUMBNAIL_FOV_DEG,
    orthoHeight: 2 * radius * THUMBNAIL_MARGIN,
    near: Math.max(distance - radius * 2, 0.01),
    far: distance + radius * 2,
  };
}

/** `data:image/png;base64,...` of captured pixels. */
export async function pngDataUrl(pixels: CapturedPixels): Promise<string> {
  const bytes = new Uint8Array(await (await encodePng(pixels)).arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}
