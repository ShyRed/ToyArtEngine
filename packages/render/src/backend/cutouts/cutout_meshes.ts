/**
 * Paper Cutout renderables (REN-14, M03 contract §9.1): one two-material mesh per
 * `transform + paperCutout` Entity, placed every Frame in `render.sync`.
 *
 * - Geometry from `CutoutGeometryCache` (outline from `cutout_shape.ts`, auto edge thickness).
 * - Materials from the toy material cache: `cutoutFront` for the caps, `cutoutEdge` for the side
 *   walls, role class `environment` (cutouts ignore `readability`; no blob shadow), the Parallax
 *   Layer in the key when the Entity has `parallaxLayer`.
 * - Placement: previous/current Tick snapshots of `transform` and `feelPose` interpolated by the
 *   Frame alpha (`cutout_pose.ts`), the Floating Origin subtracted; `facing: "camera"` turns the
 *   card once, when it appears, toward the Used Camera (never per Frame).
 * - TAE2010 (warn once per Entity): an invalid polygon (drawn as the `rect` of `size`), or `mesh`
 *   and `paperCutout` on one Entity.
 * - A changed `paperCutout` (shape, points, size, seed, color, family, thickness, pattern) or
 *   `parallaxLayer` rebuilds that Entity's mesh at the next Frame.
 *
 * Allocation-free per Frame while nothing changes. The hull outline (`outlinePx`) is drawn by the
 * outline hulls (§7.1) through {@link CutoutMeshesOptions.outlines}.
 *
 * @module
 */

import {
  type EntityId,
  getLogger,
  type Quat,
  quat,
  type Unsubscribe,
  vec3,
  type World,
} from "@toyart/core";
import type { GeneratorRegistry } from "@toyart/procgen";
import { usedCameraYawDeg } from "../../camera/active_camera.ts";
import { cutoutEdgeThickness } from "../../cutouts/cutout_params.ts";
import { cutoutOutlineOf } from "../../cutouts/cutout_shape.ts";
import type { MaterialKeyParts } from "../../materials/material_key.ts";
import { renderErrors } from "../../render_errors.ts";
import type { ToyMaterialsApi } from "../seams.ts";
import type { SyncFrame } from "../render_sync_types.ts";
import type { Material, Scene, ThreeModule } from "../three_types.ts";
import {
  type MultiMaterialMesh,
  type ThreeWithExtras,
  withExtras,
} from "../particles/three_extras.ts";
import { generatorsOf } from "../scatter/world_generators.ts";
import { type BuiltFrom, builtFrom, changed, type CutoutEntity } from "./cutout_change.ts";
import { CutoutGeometryCache } from "./cutout_geometry.ts";
import {
  composePlacement,
  type CutoutPlacement,
  POSE_STATE,
  type PoseSource,
  poseUnchanged,
  writePose,
} from "./cutout_pose.ts";

export type { CutoutEntity };

/** Hull outlines for cutouts (the outline hulls of §7.1; `CutoutHulls` in the backend); optional. */
export interface CutoutOutlines {
  /** A cutout mesh appeared (or was rebuilt) with this 1080 p outline width (0 = none). */
  attach(mesh: MultiMaterialMesh, outlinePx: number, entity: CutoutEntity): void;
  detach(mesh: MultiMaterialMesh): void;
}

/** Options of {@link CutoutMeshes}. */
export interface CutoutMeshesOptions {
  /** World yaw (deg) the Used Camera looks along, read once per card with `facing: "camera"`. */
  readonly cameraYawDeg?: (world: World) => number;
  /** Generators for the outlines. Default: the World's `generators` Resource, else the shipped ones. */
  readonly generators?: GeneratorRegistry;
  readonly outlines?: CutoutOutlines;
}

/** Derived render state of one cutout. */
interface CutoutSlot {
  readonly entity: CutoutEntity;
  mesh: MultiMaterialMesh;
  readonly snapshot: Float64Array;
  readonly facing: Quat;
  /** Half the card height (pivot `center`). */
  centerHeight: number;
  /** The Component data the mesh was built from (change detection). */
  built: BuiltFrom;
}

const log = getLogger("render");

/** The Paper Cutouts of one backend (see the module doc). */
export class CutoutMeshes {
  readonly name = "cutouts";
  readonly #three: ThreeWithExtras;
  readonly #materials: ToyMaterialsApi;
  readonly #options: CutoutMeshesOptions;
  readonly #geometries: CutoutGeometryCache;
  readonly #slots: CutoutSlot[] = [];
  readonly #byId = new Map<EntityId, CutoutSlot>();
  readonly #warned = new Set<EntityId>();
  readonly #unsubscribe: Unsubscribe[] = [];
  readonly #placement: CutoutPlacement = {
    position: vec3.create(),
    rotation: quat.identity(),
    scale: vec3.create(1, 1, 1),
  };
  #world: World | null = null;
  #scene: Scene | null = null;
  #generators: GeneratorRegistry | null = null;
  #lastTick = -1;

  constructor(three: ThreeModule, materials: ToyMaterialsApi, options: CutoutMeshesOptions = {}) {
    this.#three = withExtras(three);
    this.#materials = materials;
    this.#options = options;
    this.#geometries = new CutoutGeometryCache(this.#three);
  }

  /** Subscribes to the cutout query (existing Entities get meshes at once). Outside phases. */
  attach(world: World, scene: Scene): void {
    this.#world = world;
    this.#scene = scene;
    this.#generators = this.#options.generators ?? generatorsOf(world);
    // A model outranks a Paper Cutout on the same Entity (M04 §12.1, TAE2015).
    const query = world.query({ with: ["transform", "paperCutout"], without: ["model"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /** `render.snapshot` (postTick): previous <- current; current <- live transform and feelPose. */
  snapshot(): void {
    for (let index = 0; index < this.#slots.length; index++) {
      const slot = this.#slots[index];
      slot.snapshot.copyWithin(0, POSE_STATE, 2 * POSE_STATE);
      writePose(slot.snapshot, POSE_STATE, slot.entity);
    }
  }

  /** `render.sync` (preRender): rebuild changed cards, interpolate and place every card. */
  sync(frame: SyncFrame): void {
    const world = this.#world;
    if (world === null) return;
    const zeroTickFrame = frame.tick === this.#lastTick;
    this.#lastTick = frame.tick;
    const placement = this.#placement;
    for (let index = 0; index < this.#slots.length; index++) {
      const slot = this.#slots[index];
      if (changed(slot.built, slot.entity)) this.#rebuild(slot);
      // Writes outside Ticks (automation, setup while paused) show at once, like render sync.
      if (zeroTickFrame && !poseUnchanged(slot.snapshot, slot.entity)) {
        writePose(slot.snapshot, 0, slot.entity);
        writePose(slot.snapshot, POSE_STATE, slot.entity);
      }
      const source: PoseSource = slot.entity;
      const center = source.feelPose?.pivot === "center";
      composePlacement(
        slot.snapshot,
        frame.alpha,
        slot.facing,
        center,
        slot.centerHeight,
        placement,
      );
      const object = slot.mesh;
      object.position.set(
        placement.position.x - frame.origin.x,
        placement.position.y - frame.origin.y,
        placement.position.z - frame.origin.z,
      );
      object.quaternion.set(
        placement.rotation.x,
        placement.rotation.y,
        placement.rotation.z,
        placement.rotation.w,
      );
      object.scale.set(placement.scale.x, placement.scale.y, placement.scale.z);
      object.visible = !world.has(slot.entity, "hidden");
    }
  }

  /** The mesh of a cutout Entity, if drawn. */
  objectOf(id: EntityId): MultiMaterialMesh | undefined {
    return this.#byId.get(id)?.mesh;
  }

  /** Since M08 (§6.1, picking): every drawn cutout Entity id with its mesh. */
  *drawn(): IterableIterator<{ readonly id: EntityId; readonly mesh: MultiMaterialMesh }> {
    for (const slot of this.#slots) yield { id: slot.entity.id, mesh: slot.mesh };
  }

  /** Cutouts drawn. */
  get size(): number {
    return this.#slots.length;
  }

  /** Removes every mesh and stops listening. */
  detach(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    for (const slot of this.#slots) this.#disposeMesh(slot.mesh);
    this.#slots.length = 0;
    this.#byId.clear();
    this.#warned.clear();
    this.#geometries.dispose();
    this.#world = null;
    this.#scene = null;
  }

  #add(entity: CutoutEntity): void {
    if (this.#byId.has(entity.id) || this.#world === null) return;
    const world = this.#world;
    if (world.has(entity, "mesh")) {
      this.#warnOnce(entity.id, "the Entity also has a mesh; only the cutout is drawn");
    }
    const facing = quat.identity();
    if (entity.paperCutout.facing === "camera") {
      const yawDeg = (this.#options.cameraYawDeg ?? usedCameraYawDeg)(world);
      quat.fromYaw(facing, (yawDeg * Math.PI) / 180);
    }
    const snapshot = new Float64Array(2 * POSE_STATE);
    writePose(snapshot, 0, entity);
    writePose(snapshot, POSE_STATE, entity);
    const { mesh, centerHeight } = this.#createMesh(entity);
    const slot: CutoutSlot = {
      entity,
      mesh,
      snapshot,
      facing,
      centerHeight,
      built: builtFrom(entity),
    };
    this.#slots.push(slot);
    this.#byId.set(entity.id, slot);
  }

  #remove(id: EntityId): void {
    const slot = this.#byId.get(id);
    if (slot === undefined) return;
    this.#disposeMesh(slot.mesh);
    this.#byId.delete(id);
    this.#warned.delete(id);
    const index = this.#slots.indexOf(slot);
    const last = this.#slots.pop();
    if (last !== undefined && last !== slot) this.#slots[index] = last;
  }

  #rebuild(slot: CutoutSlot): void {
    const previous = slot.mesh;
    const { mesh, centerHeight } = this.#createMesh(slot.entity);
    mesh.position.set(previous.position.x, previous.position.y, previous.position.z);
    this.#disposeMesh(previous);
    slot.mesh = mesh;
    slot.centerHeight = centerHeight;
    slot.built = builtFrom(slot.entity);
  }

  #createMesh(entity: CutoutEntity): { mesh: MultiMaterialMesh; centerHeight: number } {
    const cutout = entity.paperCutout;
    const outline = cutoutOutlineOf(cutout, this.#requireGenerators());
    if (outline.problem !== null) this.#warnOnce(entity.id, outline.problem);
    const thickness = cutoutEdgeThickness(outline.height, cutout.edgeThickness);
    const geometry = this.#geometries.acquire(outline.points, thickness, cutout.pattern);
    const parts: MaterialKeyParts = {
      family: cutout.family,
      colorRef: cutout.color,
      roleClass: "environment",
      parallaxLayer: entity.parallaxLayer?.layer ?? -1,
      rimScale: 1,
      kind: "cutoutFront",
    };
    const materials: Material[] = [
      this.#materials.acquire(parts),
      this.#materials.acquire({ ...parts, kind: "cutoutEdge" }),
    ];
    const mesh = new this.#three.Mesh(geometry, materials) as unknown as MultiMaterialMesh;
    mesh.name = `cutout:${entity.id}`;
    mesh.userData.entityId = entity.id;
    mesh.castShadow = cutout.castShadow;
    mesh.receiveShadow = cutout.receiveShadow;
    this.#scene?.add(mesh as never);
    this.#options.outlines?.attach(mesh, cutout.outlinePx, entity);
    return { mesh, centerHeight: outline.height / 2 };
  }

  #disposeMesh(mesh: MultiMaterialMesh): void {
    this.#options.outlines?.detach(mesh);
    mesh.removeFromParent();
    this.#geometries.release(mesh.geometry);
    for (const material of mesh.material) this.#materials.release(material);
  }

  #requireGenerators(): GeneratorRegistry {
    if (this.#generators === null) throw new Error("CutoutMeshes used before attach()");
    return this.#generators;
  }

  #warnOnce(id: EntityId, reason: string): void {
    if (this.#warned.has(id)) return;
    this.#warned.add(id);
    log.warn(renderErrors.invalidPaperCutout({ entity: id, reason }));
  }
}
