/**
 * Mesh slots of render sync (split out of `render_sync.ts` in M04 without behaviour change, so the
 * glTF `model_sync.ts` is a sibling): creating the three.js Mesh of a `transform` + `mesh` Entity,
 * swapping its geometry or material when their inputs change, and releasing both.
 *
 * Internal module: `RenderSync` calls these functions.
 *
 * @module
 */

import { vec3, type World } from "@toyart/core";
import { GeometryCache } from "./geometry_cache.ts";
import type { ToyMaterials } from "./materials/toy_materials.ts";
import { CURRENT, PREVIOUS, STATE, writeState } from "./mesh_snapshot.ts";
import type { Hulls } from "./outline/hull_meshes.ts";
import type { MeshEntity, MeshSlot } from "./render_sync_types.ts";
import { materialPartsOf, readSlotStyle, type SlotStyle, slotStyleChanged } from "./slot_style.ts";
import type { ThreeModule } from "./three_types.ts";

/** What the mesh slot functions work with: one RenderSync's caches and hulls. */
export interface MeshSyncContext {
  readonly three: ThreeModule;
  readonly world: World;
  readonly geometries: GeometryCache;
  readonly materials: ToyMaterials;
  readonly hulls: Hulls;
}

/** Scratch slot style for restyling; the sync runs synchronously, so one per process is enough. */
const style: SlotStyle = readSlotStyle(undefined);

/** A new slot (and three.js Mesh) for `entity`, stored at `index` of the slot array. */
export function createMeshSlot(ctx: MeshSyncContext, entity: MeshEntity, index: number): MeshSlot {
  const mesh = entity.mesh;
  const inputs = readSlotStyle(entity);
  const geometryKey = GeometryCache.keyOf(mesh.shape, mesh.size, mesh.cornerRadius);
  const geometry = ctx.geometries.acquire(geometryKey, mesh.shape, mesh.size, mesh.cornerRadius);
  const materialEntry = ctx.materials.acquireEntry(materialPartsOf(inputs));
  const object = new ctx.three.Mesh(geometry, materialEntry.handle.material);
  object.name = `entity:${entity.id}`;
  object.userData.entityId = entity.id;
  object.castShadow = mesh.castShadow;
  object.receiveShadow = mesh.receiveShadow;
  const snapshot = new Float64Array(2 * STATE);
  // New Entities never interpolate from the origin: previous = current = the spawn state.
  writeState(snapshot, PREVIOUS, entity);
  writeState(snapshot, CURRENT, entity);
  return {
    id: entity.id,
    entity,
    object,
    snapshot,
    worldPosition: vec3.copy(vec3.create(), entity.transform.position),
    index,
    shape: mesh.shape,
    sizeX: mesh.size.x,
    sizeY: mesh.size.y,
    sizeZ: mesh.size.z,
    cornerRadius: mesh.cornerRadius,
    ...inputs,
    materialEntry,
    layer: mesh.layer,
    hidden: ctx.world.has(entity, "hidden"),
    baseY: entity.transform.position.y,
    footprintX: mesh.size.x,
    footprintZ: mesh.size.z,
    groundY: Number.NaN,
    feelX: 1,
    feelY: 1,
    feelZ: 1,
  };
}

/** Releases the slot's geometry and material (both reference counted; cached for reuse, §7.4). */
export function releaseMeshSlot(ctx: MeshSyncContext, slot: MeshSlot): void {
  ctx.geometries.release(slot.object.geometry);
  ctx.materials.release(slot.object.material);
}

/** Swaps geometry or material when their inputs changed, and keeps the hull in step. */
export function restyleMeshSlot(ctx: MeshSyncContext, slot: MeshSlot): void {
  const mesh = slot.entity.mesh;
  const object = slot.object;
  let hullChanged = false;
  if (
    mesh.shape !== slot.shape || mesh.size.x !== slot.sizeX || mesh.size.y !== slot.sizeY ||
    mesh.size.z !== slot.sizeZ || mesh.cornerRadius !== slot.cornerRadius
  ) {
    const key = GeometryCache.keyOf(mesh.shape, mesh.size, mesh.cornerRadius);
    const previous = object.geometry;
    object.geometry = ctx.geometries.acquire(key, mesh.shape, mesh.size, mesh.cornerRadius);
    ctx.geometries.release(previous);
    slot.shape = mesh.shape;
    slot.sizeX = mesh.size.x;
    slot.sizeY = mesh.size.y;
    slot.sizeZ = mesh.size.z;
    slot.cornerRadius = mesh.cornerRadius;
    hullChanged = true;
  }
  readSlotStyle(slot.entity, style);
  if (slotStyleChanged(slot, style)) {
    const previous = object.material;
    const entry = ctx.materials.acquireEntry(materialPartsOf(style));
    object.material = entry.handle.material;
    ctx.materials.release(previous);
    slot.materialEntry = entry;
    slot.color = style.color;
    slot.family = style.family;
    slot.role = style.role;
    slot.outline = style.outline;
    slot.rimScale = style.rimScale;
    slot.parallaxLayer = style.parallaxLayer;
    hullChanged = true;
  }
  slot.blobShadow = style.blobShadow;
  if (hullChanged) ctx.hulls.update(slot);
  object.castShadow = mesh.castShadow;
  object.receiveShadow = mesh.receiveShadow;
  slot.layer = mesh.layer;
}
