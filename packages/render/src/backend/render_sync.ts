/**
 * Render sync (§7.4): query hooks -> Object3D slots, interpolation, Floating Origin offset. The
 * only file that assigns Object3D.position (invariant 7): every other backend file places objects
 * through {@link placeObject}.
 *
 * Each slot keeps a float64 snapshot of the previous and the current Tick (transform plus
 * `mesh.offset`, 19 values each). `render.snapshot` (postTick) shifts current into previous and
 * reads the live Components; `render.sync` (preRender) interpolates by `alpha` and writes the
 * three.js object. Nothing is ever read back from Object3Ds into Components, and nothing here
 * writes Component data (invariant 6). The per-Frame paths allocate nothing (invariant 5).
 *
 * @module
 */

import {
  type ComponentData,
  type EntityId,
  type EntityWith,
  type Quat,
  quat,
  toOriginRelative,
  type Unsubscribe,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import type { MaterialFamilyId, StylePreset } from "@toyart/style";
import type { Mesh as MeshComponent } from "../components.ts";
import type { ColorResolver } from "./color_resolver.ts";
import { GeometryCache, type MeshShape } from "./geometry_cache.ts";
import type { Mesh, Object3D, ThreeModule } from "./three_types.ts";
import type { ToonMaterials } from "./toon_material.ts";

/** `mesh` Component data. */
type MeshData = ComponentData<typeof MeshComponent>;
/** The `mesh.layer` values. */
export type MeshLayer = MeshData["layer"];
/** An Entity render sync draws. */
type MeshEntity = EntityWith<"transform" | "mesh">;

// Snapshot layout: one state is 19 float64 values; previous at 0, current at STATE.
const STATE = 19;
const PREVIOUS = 0;
const CURRENT = STATE;
const POSITION = 0;
const ROTATION = 3;
const SCALE = 7;
const OFFSET_POSITION = 10;
const OFFSET_ROTATION = 13;
const OFFSET_SCALE = 16;

/** Derived render state of one drawn Entity. */
export interface MeshSlot {
  readonly id: EntityId;
  readonly entity: MeshEntity;
  readonly object: Mesh;
  /** Previous and current Tick state (see the layout above). */
  readonly snapshot: Float64Array;
  /** Interpolated World Position of the transform (float64, without the visual offset). */
  readonly worldPosition: Vec3;
  /** Index in the dense slot array. */
  index: number;
  shape: MeshShape;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  cornerRadius: number;
  color: string;
  family: MaterialFamilyId;
  styleVersion: number;
  layer: MeshLayer;
  hidden: boolean;
}

const scratchPrevious: Quat = quat.identity();
const scratchCurrent: Quat = quat.identity();
const scratchRotation: Quat = quat.identity();
const scratchOffsetRotation: Quat = quat.identity();
const scratchQuat: Quat = quat.identity();
const scratchOffset: Vec3 = vec3.create();
const scratchVisual: Vec3 = vec3.create();
const scratchRelative: Vec3 = vec3.create();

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

/** Inputs of one `render.sync` run. */
export interface SyncFrame {
  readonly style: Readonly<StylePreset>;
  readonly styleVersion: number;
  readonly alpha: number;
  /** Ticks completed so far (time.tick); unchanged since the last sync = a Frame with 0 Ticks. */
  readonly tick: number;
  readonly origin: Readonly<Vec3>;
}

/** Keeps one three.js Mesh per Entity with `transform` + `mesh`. */
export class RenderSync {
  /** Dense array of slots (unordered). */
  readonly slots: MeshSlot[] = [];
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #scene: Object3D;
  readonly #geometries: GeometryCache;
  readonly #materials: ToonMaterials;
  readonly #colors: ColorResolver;
  readonly #byId = new Map<EntityId, MeshSlot>();
  readonly #unsubscribe: Unsubscribe[] = [];
  #style: Readonly<StylePreset> | null = null;
  #styleVersion = -1;
  #lastTick = -1;

  constructor(
    three: ThreeModule,
    world: World,
    scene: Object3D,
    geometries: GeometryCache,
    materials: ToonMaterials,
    colors: ColorResolver,
  ) {
    this.#three = three;
    this.#world = world;
    this.#scene = scene;
    this.#geometries = geometries;
    this.#materials = materials;
    this.#colors = colors;
  }

  /** Subscribes to the query hooks (existing Entities get slots at once). Call outside phases. */
  start(style: Readonly<StylePreset>, styleVersion: number): void {
    this.#style = style;
    this.#styleVersion = styleVersion;
    const query = this.#world.query({ with: ["transform", "mesh"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /** The slot of an Entity, if it is drawn. */
  slotOf(id: EntityId): MeshSlot | undefined {
    return this.#byId.get(id);
  }

  /** `render.snapshot` (postTick): previous <- current; current <- live transform + mesh.offset. */
  snapshot(): void {
    const slots = this.slots;
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      slot.snapshot.copyWithin(PREVIOUS, CURRENT, CURRENT + STATE);
      writeState(slot.snapshot, CURRENT, slot.entity);
    }
  }

  /** `render.sync` (preRender): interpolate, offset, place and restyle every slot. */
  sync(frame: SyncFrame): void {
    this.#style = frame.style;
    this.#styleVersion = frame.styleVersion;
    const zeroTickFrame = frame.tick === this.#lastTick;
    this.#lastTick = frame.tick;
    const slots = this.slots;
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      // Writes outside Ticks (automation set, setup while paused, the inspector) show at once.
      if (zeroTickFrame && !liveEqualsCurrent(slot.snapshot, slot.entity)) {
        writeState(slot.snapshot, PREVIOUS, slot.entity);
        writeState(slot.snapshot, CURRENT, slot.entity);
      }
      this.#place(slot, frame);
      this.#restyle(slot);
      slot.hidden = this.#world.has(slot.entity, "hidden");
    }
  }

  /** Removes every object and stops listening. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    for (const slot of this.slots) {
      slot.object.removeFromParent();
      this.#geometries.release(slot.object.geometry);
      this.#materials.release(slot.object.material);
    }
    this.slots.length = 0;
    this.#byId.clear();
  }

  #add(entity: MeshEntity): void {
    if (this.#byId.has(entity.id)) return;
    const mesh = entity.mesh;
    const style = this.#requireStyle();
    const geometryKey = GeometryCache.keyOf(mesh.shape, mesh.size, mesh.cornerRadius);
    const geometry = this.#geometries.acquire(
      geometryKey,
      mesh.shape,
      mesh.size,
      mesh.cornerRadius,
    );
    const material = this.#materials.acquire(
      mesh.family,
      this.#colors.resolve(style, mesh.color),
    );
    const object = new this.#three.Mesh(geometry, material);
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
      color: mesh.color,
      family: mesh.family,
      styleVersion: this.#styleVersion,
      layer: mesh.layer,
      hidden: this.#world.has(entity, "hidden"),
    };
    this.slots.push(slot);
    this.#byId.set(entity.id, slot);
    this.#scene.add(object);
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
    const world = slot.worldPosition;
    world.x = mix(s, POSITION, t);
    world.y = mix(s, POSITION + 1, t);
    world.z = mix(s, POSITION + 2, t);
    readQuat(scratchPrevious, s, PREVIOUS + ROTATION);
    readQuat(scratchCurrent, s, CURRENT + ROTATION);
    quat.slerp(scratchRotation, scratchPrevious, scratchCurrent, t);

    // position = interpolated transform + offset.position rotated into the Entity's frame.
    vec3.set(
      scratchOffset,
      mix(s, OFFSET_POSITION, t),
      mix(s, OFFSET_POSITION + 1, t),
      mix(s, OFFSET_POSITION + 2, t),
    );
    vec3.applyQuat(scratchOffset, scratchOffset, scratchRotation);
    vec3.add(scratchVisual, world, scratchOffset);
    placeObject(slot.object, scratchVisual, frame.origin);

    // rotation = interpolated rotation * offset.rotationDeg (Euler XYZ).
    quat.fromEulerDeg(
      scratchOffsetRotation,
      mix(s, OFFSET_ROTATION, t),
      mix(s, OFFSET_ROTATION + 1, t),
      mix(s, OFFSET_ROTATION + 2, t),
    );
    quat.multiply(scratchQuat, scratchRotation, scratchOffsetRotation);
    slot.object.quaternion.set(scratchQuat.x, scratchQuat.y, scratchQuat.z, scratchQuat.w);

    // scale = transform.scale * size * offset.scale (every cached geometry fits the unit box).
    slot.object.scale.set(
      mix(s, SCALE, t) * mesh.size.x * mix(s, OFFSET_SCALE, t),
      mix(s, SCALE + 1, t) * mesh.size.y * mix(s, OFFSET_SCALE + 1, t),
      mix(s, SCALE + 2, t) * mesh.size.z * mix(s, OFFSET_SCALE + 2, t),
    );
  }

  /** Compares the cached mesh fields with the live ones and swaps geometry or material on change. */
  #restyle(slot: MeshSlot): void {
    const mesh = slot.entity.mesh;
    const object = slot.object;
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
    }
    if (
      mesh.color !== slot.color || mesh.family !== slot.family ||
      this.#styleVersion !== slot.styleVersion
    ) {
      const hex = this.#colors.resolve(this.#requireStyle(), mesh.color);
      const previous = object.material;
      object.material = this.#materials.acquire(mesh.family, hex);
      this.#materials.release(previous);
      slot.color = mesh.color;
      slot.family = mesh.family;
      slot.styleVersion = this.#styleVersion;
    }
    object.castShadow = mesh.castShadow;
    object.receiveShadow = mesh.receiveShadow;
    slot.layer = mesh.layer;
  }

  #requireStyle(): Readonly<StylePreset> {
    if (this.#style === null) throw new Error("RenderSync used before start()");
    return this.#style;
  }
}

function mix(snapshot: Float64Array, offset: number, t: number): number {
  const previous = snapshot[PREVIOUS + offset];
  return previous + (snapshot[CURRENT + offset] - previous) * t;
}

function readQuat(out: Quat, snapshot: Float64Array, offset: number): void {
  out.x = snapshot[offset];
  out.y = snapshot[offset + 1];
  out.z = snapshot[offset + 2];
  out.w = snapshot[offset + 3];
}

function writeState(snapshot: Float64Array, base: number, entity: MeshEntity): void {
  const { position, rotation, scale } = entity.transform;
  const offset = entity.mesh.offset;
  snapshot[base + POSITION] = position.x;
  snapshot[base + POSITION + 1] = position.y;
  snapshot[base + POSITION + 2] = position.z;
  snapshot[base + ROTATION] = rotation.x;
  snapshot[base + ROTATION + 1] = rotation.y;
  snapshot[base + ROTATION + 2] = rotation.z;
  snapshot[base + ROTATION + 3] = rotation.w;
  snapshot[base + SCALE] = scale.x;
  snapshot[base + SCALE + 1] = scale.y;
  snapshot[base + SCALE + 2] = scale.z;
  snapshot[base + OFFSET_POSITION] = offset.position.x;
  snapshot[base + OFFSET_POSITION + 1] = offset.position.y;
  snapshot[base + OFFSET_POSITION + 2] = offset.position.z;
  snapshot[base + OFFSET_ROTATION] = offset.rotationDeg.x;
  snapshot[base + OFFSET_ROTATION + 1] = offset.rotationDeg.y;
  snapshot[base + OFFSET_ROTATION + 2] = offset.rotationDeg.z;
  snapshot[base + OFFSET_SCALE] = offset.scale.x;
  snapshot[base + OFFSET_SCALE + 1] = offset.scale.y;
  snapshot[base + OFFSET_SCALE + 2] = offset.scale.z;
}

function liveEqualsCurrent(snapshot: Float64Array, entity: MeshEntity): boolean {
  const { position, rotation, scale } = entity.transform;
  const offset = entity.mesh.offset;
  const c = CURRENT;
  return snapshot[c + POSITION] === position.x && snapshot[c + POSITION + 1] === position.y &&
    snapshot[c + POSITION + 2] === position.z && snapshot[c + ROTATION] === rotation.x &&
    snapshot[c + ROTATION + 1] === rotation.y && snapshot[c + ROTATION + 2] === rotation.z &&
    snapshot[c + ROTATION + 3] === rotation.w && snapshot[c + SCALE] === scale.x &&
    snapshot[c + SCALE + 1] === scale.y && snapshot[c + SCALE + 2] === scale.z &&
    snapshot[c + OFFSET_POSITION] === offset.position.x &&
    snapshot[c + OFFSET_POSITION + 1] === offset.position.y &&
    snapshot[c + OFFSET_POSITION + 2] === offset.position.z &&
    snapshot[c + OFFSET_ROTATION] === offset.rotationDeg.x &&
    snapshot[c + OFFSET_ROTATION + 1] === offset.rotationDeg.y &&
    snapshot[c + OFFSET_ROTATION + 2] === offset.rotationDeg.z &&
    snapshot[c + OFFSET_SCALE] === offset.scale.x &&
    snapshot[c + OFFSET_SCALE + 1] === offset.scale.y &&
    snapshot[c + OFFSET_SCALE + 2] === offset.scale.z;
}
