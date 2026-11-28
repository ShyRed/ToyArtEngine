/**
 * Render sync (§7.4, M03 §7.1, §7.4, §11.2): query hooks → Object3D slots, interpolation, the
 * visual pose (transform, `mesh.offset`, `feelPose`), the Floating Origin offset, materials by
 * reference, outline hulls and blob shadows. The only file that assigns Object3D.position
 * (invariant 7): every other backend file places objects through {@link placeObject}.
 *
 * Each slot keeps a float64 snapshot of the previous and the current Tick (`mesh_snapshot.ts`).
 * `render.snapshot` (postTick) shifts current into previous and reads the live Components;
 * `render.sync` (preRender) interpolates by `alpha` and writes the three.js object. Nothing is ever
 * read back from Object3Ds into Components, and nothing here writes Component data (invariant 6).
 * The per-Frame paths allocate nothing (invariant 5); a material is re-acquired only when its key
 * inputs change (mesh color or family, `readability`, `styleOverride`, `parallaxLayer`), never
 * because of style (U7).
 *
 * @module
 */

import {
  type EntityId,
  toOriginRelative,
  type Unsubscribe,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import { hullRolesFor } from "../outline/outline_params.ts";
import type { QualitySettings } from "../quality.ts";
import { GeometryCache } from "./geometry_cache.ts";
import type { ToyMaterials } from "./materials/toy_materials.ts";
import {
  CURRENT,
  liveEqualsCurrent,
  mix,
  PREVIOUS,
  SCALE,
  STATE,
  writeState,
} from "./mesh_snapshot.ts";
import { Hulls } from "./outline/hull_meshes.ts";
import type { MeshEntity, MeshSlot, RenderSyncOptions, SyncFrame } from "./render_sync_types.ts";
import type { SyncExtension } from "./seams.ts";
import { BlobShadows } from "./shadows/blob_shadows.ts";
import { composeSlotPose, createSlotPose } from "./slot_pose.ts";
import { materialPartsOf, readSlotStyle, type SlotStyle, slotStyleChanged } from "./slot_style.ts";
import type { Object3D, Scene, ThreeModule } from "./three_types.ts";

export type { MeshLayer, MeshSlot, RenderSyncOptions, SyncFrame } from "./render_sync_types.ts";

const scratchRelative: Vec3 = vec3.create();
const pose = createSlotPose();
const style: SlotStyle = readSlotStyle(undefined);

/**
 * Writes `object.position` as the float32-safe position of `worldPosition` relative to the
 * Floating Origin. The only sanctioned way to position a three.js object (ADR 0015).
 */
export function placeObject(
  object: Object3D,
  worldPosition: Readonly<Vec3>,
  origin: Readonly<Vec3>,
): void {
  toOriginRelative(scratchRelative, worldPosition, origin);
  object.position.x = scratchRelative.x;
  object.position.y = scratchRelative.y;
  object.position.z = scratchRelative.z;
}

/** Keeps one three.js Mesh per Entity with `transform` + `mesh` (and no `paperCutout`). */
export class RenderSync {
  /** Dense array of slots (unordered). */
  readonly slots: MeshSlot[] = [];
  /** Outline hulls of the slots (§7.1). */
  readonly hulls: Hulls;
  /** Blob shadows of the slots (§7.4); add `blobs.mesh` to the scene once. */
  readonly blobs: BlobShadows;
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #scene: Scene;
  readonly #geometries: GeometryCache;
  readonly #materials: ToyMaterials;
  readonly #byId = new Map<EntityId, MeshSlot>();
  readonly #unsubscribe: Unsubscribe[] = [];
  readonly #extensions: SyncExtension[] = [];
  #started = false;
  #lastTick = -1;

  constructor(
    three: ThreeModule,
    world: World,
    scene: Scene,
    geometries: GeometryCache,
    materials: ToyMaterials,
    options: RenderSyncOptions,
  ) {
    this.#three = three;
    this.#world = world;
    this.#scene = scene;
    this.#geometries = geometries;
    this.#materials = materials;
    this.hulls = new Hulls(three, hullRolesFor(options.quality.outlineRoles));
    this.blobs = new BlobShadows(three, options.shared, {
      cameraPhysics: options.cameraPhysics,
      hasFloorChannel: options.quality.ao !== "off",
    });
    scene.add(this.blobs.mesh);
  }

  /** Subscribes to the query hooks (existing Entities get slots at once). Call outside phases. */
  start(): void {
    this.#started = true;
    const query = this.#world.query({ with: ["transform", "mesh"], without: ["paperCutout"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
    for (const extension of this.#extensions) extension.attach(this.#world, this.#scene);
  }

  /** Adds a per-slot extension (cutouts, tufts): attached now or at start, detached at dispose. */
  addExtension(extension: SyncExtension): void {
    this.#extensions.push(extension);
    if (this.#started) extension.attach(this.#world, this.#scene);
  }

  /** Quality switch only: hull roles and the blob alpha clamp of the new Quality Preset. */
  applyQuality(quality: QualitySettings): void {
    this.hulls.setRoles(hullRolesFor(quality.outlineRoles));
    this.blobs.setFloorChannel(quality.ao !== "off");
  }

  /** The slot of an Entity, if it is drawn. */
  slotOf(id: EntityId): MeshSlot | undefined {
    return this.#byId.get(id);
  }

  /** `render.snapshot` (postTick): previous <- current; current <- live Components. */
  snapshot(): void {
    const slots = this.slots;
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      slot.snapshot.copyWithin(PREVIOUS, CURRENT, CURRENT + STATE);
      writeState(slot.snapshot, CURRENT, slot.entity);
    }
  }

  /** `render.sync` (preRender): restyle, interpolate, place; then extensions and blob shadows. */
  sync(frame: SyncFrame): void {
    const zeroTickFrame = frame.tick === this.#lastTick;
    this.#lastTick = frame.tick;
    const slots = this.slots;
    const extensions = this.#extensions;
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      // Writes outside Ticks (automation set, setup while paused, the inspector) show at once.
      if (zeroTickFrame && !liveEqualsCurrent(slot.snapshot, slot.entity)) {
        writeState(slot.snapshot, PREVIOUS, slot.entity);
        writeState(slot.snapshot, CURRENT, slot.entity);
      }
      this.#restyle(slot);
      this.#place(slot, frame);
      slot.hidden = this.#world.has(slot.entity, "hidden");
      for (let e = 0; e < extensions.length; e++) extensions[e].update(slot, frame);
    }
    this.blobs.update(slots, frame);
  }

  /** Removes every object, hull and blob mesh and stops listening. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    for (const extension of this.#extensions) extension.detach();
    this.#extensions.length = 0;
    for (const slot of this.slots) {
      this.hulls.remove(slot);
      slot.object.removeFromParent();
      this.#geometries.release(slot.object.geometry);
      this.#materials.release(slot.object.material);
    }
    this.slots.length = 0;
    this.#byId.clear();
    this.hulls.dispose();
    this.blobs.dispose();
  }

  #add(entity: MeshEntity): void {
    if (this.#byId.has(entity.id)) return;
    const mesh = entity.mesh;
    const inputs = readSlotStyle(entity);
    const geometryKey = GeometryCache.keyOf(mesh.shape, mesh.size, mesh.cornerRadius);
    const geometry = this.#geometries.acquire(
      geometryKey,
      mesh.shape,
      mesh.size,
      mesh.cornerRadius,
    );
    const materialEntry = this.#materials.acquireEntry(materialPartsOf(inputs));
    const object = new this.#three.Mesh(geometry, materialEntry.handle.material);
    object.name = `entity:${entity.id}`;
    object.userData.entityId = entity.id;
    object.castShadow = mesh.castShadow;
    object.receiveShadow = mesh.receiveShadow;
    const snapshot = new Float64Array(2 * STATE);
    // New Entities never interpolate from the origin: previous = current = the spawn state.
    writeState(snapshot, PREVIOUS, entity);
    writeState(snapshot, CURRENT, entity);
    const slot: MeshSlot = {
      id: entity.id,
      entity,
      object,
      snapshot,
      worldPosition: vec3.copy(vec3.create(), entity.transform.position),
      index: this.slots.length,
      shape: mesh.shape,
      sizeX: mesh.size.x,
      sizeY: mesh.size.y,
      sizeZ: mesh.size.z,
      cornerRadius: mesh.cornerRadius,
      ...inputs,
      materialEntry,
      layer: mesh.layer,
      hidden: this.#world.has(entity, "hidden"),
      baseY: entity.transform.position.y,
      footprintX: mesh.size.x,
      footprintZ: mesh.size.z,
      groundY: Number.NaN,
    };
    this.slots.push(slot);
    this.#byId.set(entity.id, slot);
    this.#scene.add(object);
    this.hulls.update(slot);
  }

  #remove(id: EntityId): void {
    const slot = this.#byId.get(id);
    if (slot === undefined) return;
    this.#byId.delete(id);
    const last = this.slots.pop();
    if (last !== undefined && last !== slot) {
      this.slots[slot.index] = last;
      last.index = slot.index;
    }
    this.hulls.remove(slot);
    slot.object.removeFromParent();
    // Cached geometry and materials stay for reuse (§7.4); both are reference counted, and unused
    // ones are disposed once too many pile up.
    this.#geometries.release(slot.object.geometry);
    this.#materials.release(slot.object.material);
  }

  #place(slot: MeshSlot, frame: SyncFrame): void {
    const s = slot.snapshot;
    const t = frame.alpha;
    const mesh = slot.entity.mesh;
    composeSlotPose(s, t, mesh.size.x, mesh.size.y, mesh.size.z, slot.worldPosition, pose);
    placeObject(slot.object, pose.position, frame.origin);
    const q = pose.rotation;
    slot.object.quaternion.set(q.x, q.y, q.z, q.w);
    slot.object.scale.set(pose.scale.x, pose.scale.y, pose.scale.z);
    slot.baseY = pose.baseY;
    slot.footprintX = Math.abs(mesh.size.x * mix(s, SCALE, t));
    slot.footprintZ = Math.abs(mesh.size.z * mix(s, SCALE + 2, t));
  }

  /** Swaps geometry or material when their inputs changed, and keeps the hull in step. */
  #restyle(slot: MeshSlot): void {
    const mesh = slot.entity.mesh;
    const object = slot.object;
    let hullChanged = false;
    if (
      mesh.shape !== slot.shape || mesh.size.x !== slot.sizeX || mesh.size.y !== slot.sizeY ||
      mesh.size.z !== slot.sizeZ || mesh.cornerRadius !== slot.cornerRadius
    ) {
      const key = GeometryCache.keyOf(mesh.shape, mesh.size, mesh.cornerRadius);
      const previous = object.geometry;
      object.geometry = this.#geometries.acquire(key, mesh.shape, mesh.size, mesh.cornerRadius);
      this.#geometries.release(previous);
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
      const entry = this.#materials.acquireEntry(materialPartsOf(style));
      object.material = entry.handle.material;
      this.#materials.release(previous);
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
    if (hullChanged) this.hulls.update(slot);
    object.castShadow = mesh.castShadow;
    object.receiveShadow = mesh.receiveShadow;
    slot.layer = mesh.layer;
  }
}
