/**
 * Render sync (§7.4, M03 §7.1, §7.4, §11.2): query hooks → Object3D slots, interpolation, the
 * visual pose (transform, `mesh.offset`, `feelPose`), the Floating Origin offset, materials by
 * reference, outline hulls and blob shadows. The only file that assigns Object3D.position
 * (invariant 7): every other backend file places objects through {@link placeObject}. Creating and
 * restyling the mesh of a slot lives in `mesh_sync.ts` (split in M04, next to `model_sync.ts`).
 *
 * M04 (§12.1): Entities with `model` are drawn by the model slots of {@link ModelSync} (loading,
 * model or checker toy block), placed here like meshes: native size × `transform.scale` ×
 * `model.offset.scale`, feel pivots from the bounds, footprint = bounds x/z × scale. One renderable
 * per Entity, by precedence `model` > `paperCutout` > `mesh` (TAE2015, `renderable_precedence.ts`).
 * Stop-motion model slots (ANI-08) show `feelPose` without interpolation and, with
 * `holdTransform`, their transform too (`skinning/stepping.ts`).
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
import type { GeometryCache } from "./geometry_cache.ts";
import type { ToyMaterials } from "./materials/toy_materials.ts";
import {
  CURRENT,
  liveEqualsCurrent,
  mix,
  OFFSET_SCALE,
  PREVIOUS,
  SCALE,
  STATE,
  writeState,
} from "./mesh_snapshot.ts";
import {
  createMeshSlot,
  type MeshSyncContext,
  releaseMeshSlot,
  restyleMeshSlot,
} from "./mesh_sync.ts";
import { type ModelCounts, ModelSync } from "./models/model_sync.ts";
import type { ModelSlot } from "./models/model_slot.ts";
import { RenderablePrecedence } from "./models/renderable_precedence.ts";
import { Hulls } from "./outline/hull_meshes.ts";
import type {
  DrawnSlot,
  MeshEntity,
  MeshSlot,
  RenderSyncOptions,
  SyncFrame,
} from "./render_sync_types.ts";
import type { SyncExtension } from "./seams.ts";
import { BlobShadows } from "./shadows/blob_shadows.ts";
import { ModelSkinning } from "./skinning/skinning_system.ts";
import { steppedAlpha, transformAlpha } from "./skinning/stepping.ts";
import { composeSlotPose, createSlotPose } from "./slot_pose.ts";
import type { Object3D, Scene, ThreeModule } from "./three_types.ts";

export type { MeshLayer, MeshSlot, RenderSyncOptions, SyncFrame } from "./render_sync_types.ts";

const scratchRelative: Vec3 = vec3.create();
const pose = createSlotPose();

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
  /** glTF model slots (M04 §12.1). */
  readonly models: ModelSync;
  /** Pose sampling of the skinned model slots (`render.skinning`, M04 §12.6). */
  readonly skinning: ModelSkinning;
  readonly #precedence: RenderablePrecedence;
  readonly #world: World;
  readonly #scene: Scene;
  readonly #geometries: GeometryCache;
  readonly #materials: ToyMaterials;
  readonly #meshContext: MeshSyncContext;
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
    this.#world = world;
    this.#scene = scene;
    this.#geometries = geometries;
    this.#materials = materials;
    this.hulls = new Hulls(three, hullRolesFor(options.quality.outlineRoles));
    this.#meshContext = { three, world, geometries, materials, hulls: this.hulls };
    this.skinning = new ModelSkinning(world);
    this.models = new ModelSync({
      three,
      world,
      geometries,
      materials,
      hulls: this.hulls,
      skinning: this.skinning,
    });
    this.#precedence = new RenderablePrecedence(world);
    this.blobs = new BlobShadows(three, options.shared, {
      cameraPhysics: options.cameraPhysics,
      hasFloorChannel: options.quality.ao !== "off",
    });
    scene.add(this.blobs.mesh);
  }

  /** Subscribes to the query hooks (existing Entities get slots at once). Call outside phases. */
  start(): void {
    this.#started = true;
    const query = this.#world.query({
      with: ["transform", "mesh"],
      without: ["paperCutout", "model"],
    });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
    this.models.start(this.#scene);
    this.#precedence.start();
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

  /** The mesh slot of an Entity, if it is drawn as a mesh. */
  slotOf(id: EntityId): MeshSlot | undefined {
    return this.#byId.get(id);
  }

  /** The mesh or model slot of an Entity, if it is drawn (camera follow, objectOf). */
  drawnSlotOf(id: EntityId): DrawnSlot | undefined {
    return this.#byId.get(id) ?? this.models.slotOf(id);
  }

  /** Counts the model slots by what they draw (`renderInfo().models`). */
  modelCounts(out: ModelCounts): ModelCounts {
    return this.models.counts(out);
  }

  /** `render.snapshot` (postTick): previous <- current; current <- live Components. */
  snapshot(): void {
    const slots = this.slots;
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      slot.snapshot.copyWithin(PREVIOUS, CURRENT, CURRENT + STATE);
      writeState(slot.snapshot, CURRENT, slot.entity);
    }
    this.models.snapshot();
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
      restyleMeshSlot(this.#meshContext, slot);
      this.#place(slot, frame);
      slot.hidden = this.#world.has(slot.entity, "hidden");
      for (let e = 0; e < extensions.length; e++) extensions[e].update(slot, frame);
    }
    const models = this.models.slots;
    for (let index = 0; index < models.length; index++) {
      const slot = models[index];
      this.models.prepare(slot, zeroTickFrame);
      this.#placeModel(slot, frame);
    }
    this.blobs.update(slots, frame, models);
  }

  /**
   * `render.skinning` (preRender, after sync): samples the skinned model slots Animation LOD picks
   * (M18 §10); `full` samples every one (deterministic captures).
   */
  sample(frame: SyncFrame, full = false): void {
    this.skinning.sample(this.models.slots, frame.alpha, full);
  }

  /** Removes every object, hull and blob mesh and stops listening. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    this.#precedence.dispose();
    this.models.dispose();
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
    const slot = createMeshSlot(this.#meshContext, entity, this.slots.length);
    this.slots.push(slot);
    this.#byId.set(entity.id, slot);
    this.#scene.add(slot.object);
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
    releaseMeshSlot(this.#meshContext, slot);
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
    copyFeel(slot, pose.feelScale);
    slot.footprintX = Math.abs(mesh.size.x * mix(s, SCALE, t));
    slot.footprintZ = Math.abs(mesh.size.z * mix(s, SCALE + 2, t));
  }

  /** Places a model slot's root: native size, bounds pivots, stepped feel and held transforms. */
  #placeModel(slot: ModelSlot, frame: SyncFrame): void {
    const s = slot.snapshot;
    const t = transformAlpha(slot.stepFps, slot.holdTransform, frame.alpha);
    const feelT = steppedAlpha(slot.stepFps, frame.alpha);
    composeSlotPose(s, t, 1, 1, 1, slot.worldPosition, pose, slot.pivot, feelT);
    placeObject(slot.object, pose.position, frame.origin);
    const q = pose.rotation;
    slot.object.quaternion.set(q.x, q.y, q.z, q.w);
    slot.object.scale.set(pose.scale.x, pose.scale.y, pose.scale.z);
    slot.baseY = pose.baseY;
    copyFeel(slot, pose.feelScale);
    const { min, max } = slot.bounds;
    slot.footprintX = Math.abs((max.x - min.x) * mix(s, SCALE, t) * mix(s, OFFSET_SCALE, t));
    slot.footprintZ = Math.abs(
      (max.z - min.z) * mix(s, SCALE + 2, t) * mix(s, OFFSET_SCALE + 2, t),
    );
  }
}

/** Copies the feel pose scale into a slot (blob squash, M21 §8.2). */
function copyFeel(slot: DrawnSlot, feel: Readonly<Vec3>): void {
  slot.feelX = feel.x;
  slot.feelY = feel.y;
  slot.feelZ = feel.z;
}
