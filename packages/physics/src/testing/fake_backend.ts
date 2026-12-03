/**
 * An allocation-free, in-memory {@link PhysicsBackend} double (M02 contract §15.4, §16.2): flat
 * ground plus AABB boxes, queries against them and preallocated event buffers. The PERF-05 gate
 * (`physics_alloc_test.ts`) and the feel-layer tests run the physics Systems on it without Rapier.
 * `moveCharacter` delegates to `fake_character.ts` (stream P2).
 *
 * Simplifications: every collider is its AABB (rotation ignored), dynamic bodies fall with gravity
 * onto the ground plane and never sleep, driven bodies jump to their target, contacts produce no
 * events (tests write the buffers directly). Slots share the backend-independent
 * {@link SlotRecord}, so external-write detection and writeback are the production code.
 *
 * @module
 */

import {
  degToRad,
  type Entity,
  type EntityId,
  getLogger,
  type Logger,
  type Quat,
  type Vec3,
  type World,
} from "@toyart/core";
import type {
  BackendHit,
  BackendStats,
  CharacterMoveRequest,
  CharacterMoveResult,
  DebugVisitor,
  PhysicsBackend,
  PhysicsBackendFactory,
  PhysicsEventBuffers,
} from "../backend/physics_backend.ts";
import { LayerTable } from "../collision_layers.ts";
import { characterShapeValid } from "../components/character_controller.ts";
import type { ResolvedPhysicsOptions } from "../physics_options.ts";
import type { QueryShape } from "../physics_world.ts";
import { bodyAxisLocks, characterLocksZ, zeroLocked } from "../sync/axis_locks.ts";
import { createEventBuffers } from "../sync/event_buffers.ts";
import { ImpulseQueue } from "../sync/impulse_queue.ts";
import { toPhysicsPosition } from "../sync/origin_convert.ts";
import { trackedOrigin } from "../sync/origin_shift.ts";
import { desiredSlotKind, meshOf, SlotRecord } from "../sync/slot_record.ts";
import {
  moveFakeCharacter,
  readFakeCharacterPosition,
  removeFakeCharacter,
  setFakeCharacterPosition,
  syncFakeCharacter,
} from "./fake_character.ts";
import { castFakeRay, castFakeShape, overlapFake } from "./fake_queries.ts";
import { FloatQuat, FloatVec3 } from "../sync/float_vectors.ts";

/** One axis-aligned box of the fake scene (origin-relative). */
export interface FakeBox {
  readonly entity: EntityId;
  readonly min: Vec3;
  readonly max: Vec3;
  oneWay: boolean;
  sensor: boolean;
  /** True for kinematicPosition / kinematicVelocity bodies (carriers). */
  driven: boolean;
  /** Collision Layer bit index (queries); 0 when unknown. */
  layer?: number;
}

/** What the fake resolves characters and queries against. */
export interface FakeScene {
  /** Height of the infinite flat ground plane (origin-relative y). */
  groundY: number;
  /** Boxes in creation order; entries past `boxCount` are spare capacity. */
  readonly boxes: FakeBox[];
  boxCount: number;
}

/** A fake slot: pose, velocities and the box of its collider. */
class FakeSlot extends SlotRecord {
  readonly position: Vec3 = new FloatVec3();
  readonly rotation: Quat = new FloatQuat();
  readonly velocity: Vec3 = new FloatVec3();
  /** rad/s */
  readonly angular: Vec3 = new FloatVec3();
  readonly half: Vec3 = new FloatVec3();
  readonly target: Vec3 = new FloatVec3();
  readonly targetRotation: Quat = new FloatQuat();
  readonly previousTarget: Vec3 = new FloatVec3();
  readonly previousTargetRotation: Quat = new FloatQuat();
  box: FakeBox | null = null;
  gravityScale = 1;
  mass = 1;
}

const scratch: Vec3 = new FloatVec3();

/** The fake backend: a ready PhysicsBackend over a {@link FakeScene}. */
export class FakeBackend implements PhysicsBackend {
  readonly ready = true;
  readonly scene: FakeScene = { groundY: 0, boxes: [], boxCount: 0 };
  readonly events: PhysicsEventBuffers = createEventBuffers();
  readonly stats: BackendStats = {
    bodies: 0,
    awakeBodies: 0,
    colliders: 0,
    characters: 0,
    joints: 0,
    stepMs: 0,
    steps: 0,
  };
  readonly layers: LayerTable;
  readonly #gravity: Readonly<Vec3>;
  readonly #fixedDelta: number;
  readonly #slots = new Map<EntityId, FakeSlot>();
  readonly #list: FakeSlot[] = [];
  readonly #impulses = new ImpulseQueue();
  #world: World | null = null;
  #log: Logger = getLogger("physics");

  constructor(options: ResolvedPhysicsOptions, fixedDelta: number) {
    this.layers = new LayerTable(options.layers, options.ignoredLayerPairs);
    this.#gravity = options.gravity;
    this.#fixedDelta = fixedDelta;
  }

  /** The Plugin logger (tests). */
  get log(): Logger {
    return this.#log;
  }

  attach(world: World, log: Logger): void {
    this.#world = world;
    this.#log = log;
  }

  record(entity: EntityId): SlotRecord | undefined {
    return this.#slots.get(entity);
  }

  oneWayTop(collider: number): number {
    const box = this.scene.boxes[collider];
    return collider < this.scene.boxCount && box !== undefined && box.oneWay
      ? box.max.y
      : Number.NaN;
  }

  syncEntity(entity: Entity): void {
    const desired = desiredSlotKind(entity);
    let slot = this.#slots.get(entity.id);
    if (desired === "none") {
      if (slot !== undefined) this.removeEntity(entity.id, true);
      return;
    }
    if (slot !== undefined && slot.needsRebuild(entity, desired)) {
      this.removeEntity(entity.id, true);
      slot = undefined;
    }
    if (slot === undefined) {
      slot = new FakeSlot(entity.id);
      this.#slots.set(entity.id, slot);
      this.#list.push(slot);
      this.#build(slot, entity, desired);
      return;
    }
    if (slot.kind !== "refused") this.#update(slot, entity);
  }

  #build(slot: FakeSlot, entity: Entity, desired: ReturnType<typeof desiredSlotKind>): void {
    slot.captureBuildInputs(entity, desired);
    const transform = entity.transform!;
    slot.knowTransform(transform.position, transform.rotation);
    slot.lane = transform.position.z;
    toPhysicsPosition(slot.position, transform.position, this.#origin());
    copyQuat(slot.rotation, transform.rotation);
    if (desired === "conflict" || (entity.rigidBody !== undefined && entity.parent !== undefined)) {
      return;
    }
    if (desired === "character") {
      const controller = entity.characterController!;
      if (!characterShapeValid(controller)) return;
      slot.kind = "character";
      slot.lockTranslation.z = characterLocksZ(controller, this.#perspective());
      syncFakeCharacter(this.scene, entity.id, controller, slot.position);
      this.stats.characters++;
      return;
    }
    if (desired === "none") return;
    slot.kind = desired;
    const body = entity.rigidBody;
    if (body !== undefined) {
      bodyAxisLocks(body, this.#perspective(), slot.lockTranslation, slot.lockRotation);
      slot.knowVelocities(body.velocity, body.angularVelocity);
      copyVec(slot.velocity, body.velocity);
      slot.angular.x = degToRad(body.angularVelocity.x);
      slot.angular.y = degToRad(body.angularVelocity.y);
      slot.angular.z = degToRad(body.angularVelocity.z);
      slot.gravityScale = body.kind === "dynamic" ? body.gravityScale : 0;
      slot.mass = body.mass > 0 ? body.mass : 1;
      this.stats.bodies++;
    }
    copyVec(slot.target, slot.position);
    copyVec(slot.previousTarget, slot.position);
    copyQuat(slot.targetRotation, slot.rotation);
    copyQuat(slot.previousTargetRotation, slot.rotation);
    if (entity.collider !== undefined) this.#addBox(slot, entity);
  }

  /** The collider's AABB (box: size; sphere, capsule, cylinder: bounds; others: mesh or 1 m). */
  #addBox(slot: FakeSlot, entity: Entity): void {
    const collider = entity.collider!;
    const shape = collider.shape;
    const scale = entity.transform!.scale;
    const half = slot.half;
    if (shape.kind === "box") copyVec(half, shape.size);
    else if (shape.kind === "sphere") half.x = half.y = half.z = shape.radius * 2;
    else if (shape.kind === "capsule" || shape.kind === "cylinder") {
      half.x = half.z = shape.radius * 2;
      half.y = shape.height;
    } else {
      const mesh = meshOf(entity);
      half.x = mesh?.size.x ?? 1;
      half.y = mesh?.size.y ?? 1;
      half.z = mesh?.size.z ?? 1;
    }
    half.x = Math.abs(half.x * scale.x) / 2;
    half.y = Math.abs(half.y * scale.y) / 2;
    half.z = Math.abs(half.z * scale.z) / 2;
    const box: FakeBox = {
      entity: slot.entity,
      min: new FloatVec3(),
      max: new FloatVec3(),
      oneWay: collider.oneWay,
      sensor: collider.sensor,
      driven: slot.kind === "kinematicPosition" || slot.kind === "kinematicVelocity",
      layer: Math.max(0, this.layers.indexOf(collider.layer)),
    };
    slot.box = box;
    const scene = this.scene;
    scene.boxes.splice(scene.boxCount, 0, box);
    scene.boxCount++;
    this.stats.colliders++;
    placeBox(slot);
  }

  #update(slot: FakeSlot, entity: Entity): void {
    const transform = entity.transform!;
    const body = entity.rigidBody;
    if (body !== undefined) {
      bodyAxisLocks(body, this.#perspective(), slot.lockTranslation, slot.lockRotation);
      if (slot.kind === "dynamic" && slot.velocityChanged(body)) {
        copyVec(slot.velocity, body.velocity);
        zeroLocked(slot.velocity, slot.lockTranslation);
        slot.knowVelocities(body.velocity, body.angularVelocity);
      }
    }
    if (slot.kind === "character") {
      const controller = entity.characterController!;
      slot.lockTranslation.z = characterLocksZ(controller, this.#perspective());
      syncFakeCharacter(this.scene, entity.id, controller, slot.position);
    }
    if (slot.kind === "kinematicPosition" && !slot.teleportPending) return;
    if (!slot.teleportPending && !slot.transformChanged(transform)) return;
    slot.teleportPending = false;
    toPhysicsPosition(slot.position, transform.position, this.#origin());
    copyQuat(slot.rotation, transform.rotation);
    if (slot.kind === "character") setFakeCharacterPosition(this.scene, slot.entity, slot.position);
    if (slot.kind === "kinematicPosition") {
      copyVec(slot.target, slot.position);
      copyVec(slot.previousTarget, slot.position);
    }
    if (slot.lockTranslation.z) slot.lane = transform.position.z;
    slot.knowTransform(transform.position, transform.rotation);
    placeBox(slot);
  }

  removeEntity(entity: EntityId, _alive: boolean): void {
    const slot = this.#slots.get(entity);
    if (slot === undefined) return;
    this.#slots.delete(entity);
    this.#list.splice(this.#list.indexOf(slot), 1);
    if (slot.box !== null) {
      const scene = this.scene;
      const index = scene.boxes.indexOf(slot.box);
      scene.boxes.splice(index, 1);
      scene.boxCount--;
      this.stats.colliders--;
    }
    if (slot.kind === "character") {
      removeFakeCharacter(this.scene, entity);
      this.stats.characters--;
    } else if (slot.kind !== "static" && slot.kind !== "refused") {
      this.stats.bodies--;
    }
  }

  setDrivenTarget(entity: EntityId, position: Readonly<Vec3>, rotation: Readonly<Quat>): void {
    const slot = this.#slots.get(entity);
    if (slot === undefined || !isDriven(slot)) return;
    copyVec(slot.previousTarget, slot.target);
    copyQuat(slot.previousTargetRotation, slot.targetRotation);
    copyVec(slot.target, position);
    copyQuat(slot.targetRotation, rotation);
  }

  readDrivenPoses(entity: EntityId, c0: Vec3, q0: Quat, c1: Vec3, q1: Quat): boolean {
    const slot = this.#slots.get(entity);
    if (slot === undefined || !isDriven(slot)) return false;
    copyVec(c0, slot.previousTarget);
    copyQuat(q0, slot.previousTargetRotation);
    copyVec(c1, slot.target);
    copyQuat(q1, slot.targetRotation);
    return true;
  }

  refreshOneWayTops(): void {}

  moveCharacter(request: CharacterMoveRequest, out: CharacterMoveResult): void {
    moveFakeCharacter(this.scene, request, out);
  }

  setCharacterNextPosition(entity: EntityId, position: Readonly<Vec3>): void {
    setFakeCharacterPosition(this.scene, entity, position);
  }

  queueImpulse(entity: EntityId, impulse: Readonly<Vec3>): void {
    this.#impulses.push(entity, 0, impulse);
  }

  queueVelocity(entity: EntityId, velocity: Readonly<Vec3>): void {
    this.#impulses.push(entity, 1, velocity);
  }

  step(): void {
    const queue = this.#impulses;
    for (let i = 0; i < queue.count; i++) {
      const slot = this.#slots.get(queue.entity(i));
      if (slot === undefined || slot.kind !== "dynamic") continue;
      queue.vector(i, scratch);
      zeroLocked(scratch, slot.lockTranslation);
      if (queue.kind(i) === 0) {
        slot.velocity.x += scratch.x / slot.mass;
        slot.velocity.y += scratch.y / slot.mass;
        slot.velocity.z += scratch.z / slot.mass;
      } else copyVec(slot.velocity, scratch);
    }
    queue.clear();
    this.#integrate(true);
  }

  settle(): void {
    this.#integrate(false);
  }

  /** One fake step: driven bodies reach their target, dynamic bodies fall onto the ground plane. */
  #integrate(drive: boolean): void {
    const dt = this.#fixedDelta;
    const g = this.#world?.resource("physics").gravity ?? this.#gravity;
    const list = this.#list;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      if (isDriven(slot)) {
        if (drive) {
          slot.velocity.x = (slot.target.x - slot.position.x) / dt;
          slot.velocity.y = (slot.target.y - slot.position.y) / dt;
          slot.velocity.z = (slot.target.z - slot.position.z) / dt;
          copyVec(slot.position, slot.target);
          copyQuat(slot.rotation, slot.targetRotation);
        } else {
          copyVec(slot.target, slot.position);
          copyVec(slot.previousTarget, slot.position);
        }
      } else if (slot.kind === "dynamic") {
        if (slot.frozen) continue;
        slot.velocity.x += g.x * slot.gravityScale * dt;
        slot.velocity.y += g.y * slot.gravityScale * dt;
        slot.velocity.z += g.z * slot.gravityScale * dt;
        zeroLocked(slot.velocity, slot.lockTranslation);
        slot.position.x += slot.velocity.x * dt;
        slot.position.y += slot.velocity.y * dt;
        slot.position.z += slot.velocity.z * dt;
        const floor = this.scene.groundY + slot.half.y;
        if (slot.position.y < floor) {
          slot.position.y = floor;
          if (slot.velocity.y < 0) slot.velocity.y = 0;
        }
      } else continue;
      placeBox(slot);
    }
    this.stats.awakeBodies = this.stats.bodies;
    this.stats.steps++;
  }

  reset(): void {
    this.#slots.clear();
    this.#list.length = 0;
    this.scene.boxes.length = 0;
    this.scene.boxCount = 0;
    this.stats.bodies = this.stats.colliders = this.stats.characters = 0;
    this.stats.steps = 0;
  }

  recover(): void {
    this.reset();
  }

  setFrozen(entity: EntityId, frozen: boolean): boolean {
    const slot = this.#slots.get(entity);
    if (slot === undefined || slot.kind !== "dynamic") return false;
    slot.frozen = frozen;
    if (frozen) slot.velocity.x = slot.velocity.y = slot.velocity.z = 0;
    return true;
  }

  shiftOrigin(delta: Readonly<Vec3>): void {
    for (const slot of this.#list) {
      slot.position.x += delta.x;
      slot.position.y += delta.y;
      slot.position.z += delta.z;
      for (const v of [slot.target, slot.previousTarget]) {
        v.x += delta.x;
        v.y += delta.y;
        v.z += delta.z;
      }
      if (slot.kind === "character") {
        setFakeCharacterPosition(this.scene, slot.entity, slot.position);
      }
      placeBox(slot);
    }
  }

  readBody(
    entity: EntityId,
    outPosition: Vec3,
    outRotation: Quat,
    outVelocity: Vec3,
    outAngular: Vec3,
  ): boolean {
    const slot = this.#slots.get(entity);
    if (slot === undefined || slot.kind === "static" || slot.kind === "refused") return false;
    if (slot.kind === "character") {
      if (!readFakeCharacterPosition(this.scene, entity, outPosition)) return false;
      copyQuat(outRotation, slot.rotation);
      outVelocity.x = outVelocity.y = outVelocity.z = 0;
      outAngular.x = outAngular.y = outAngular.z = 0;
      return true;
    }
    copyVec(outPosition, slot.position);
    copyQuat(outRotation, slot.rotation);
    copyVec(outVelocity, slot.velocity);
    copyVec(outAngular, slot.angular);
    return true;
  }

  castRay(
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: BackendHit,
  ): boolean {
    return castFakeRay(
      this.scene,
      origin,
      direction,
      maxDistance,
      mask,
      exclude,
      includeSensors,
      out,
    );
  }

  castShape(
    shape: QueryShape,
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: BackendHit,
  ): boolean {
    return castFakeShape(
      this.scene,
      shape,
      origin,
      direction,
      maxDistance,
      mask,
      exclude,
      includeSensors,
      out,
    );
  }

  overlap(
    shape: QueryShape,
    position: Readonly<Vec3>,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: EntityId[],
  ): number {
    return overlapFake(this.scene, shape, position, mask, exclude, includeSensors, out);
  }

  visitDebug(visitor: DebugVisitor, _maxContacts: number): void {
    for (const slot of this.#list) {
      if (slot.box === null) continue;
      scratch.x = slot.half.x * 2;
      scratch.y = slot.half.y * 2;
      scratch.z = slot.half.z * 2;
      const bodyClass = slot.kind === "dynamic" ? "dynamic" : isDriven(slot) ? "driven" : "static";
      visitor.shape(
        slot.entity,
        "box",
        slot.position,
        slot.rotation,
        scratch,
        bodyClass,
        slot.box.sensor,
        slot.box.oneWay,
      );
    }
  }

  dispose(): void {
    this.reset();
  }

  #origin(): Readonly<Vec3> {
    return this.#world === null ? ZERO : trackedOrigin(this.#world).position;
  }

  #perspective() {
    return this.#world?.resource("perspective").current ?? "full3d";
  }
}

const ZERO: Readonly<Vec3> = Object.freeze({ x: 0, y: 0, z: 0 });

function isDriven(slot: FakeSlot): boolean {
  return slot.kind === "kinematicPosition" || slot.kind === "kinematicVelocity";
}

/** The slot's box around its position. */
function placeBox(slot: FakeSlot): void {
  const box = slot.box;
  if (box === null) return;
  box.min.x = slot.position.x - slot.half.x;
  box.min.y = slot.position.y - slot.half.y;
  box.min.z = slot.position.z - slot.half.z;
  box.max.x = slot.position.x + slot.half.x;
  box.max.y = slot.position.y + slot.half.y;
  box.max.z = slot.position.z + slot.half.z;
}

function copyVec(out: Vec3, from: Readonly<Vec3>): void {
  out.x = from.x;
  out.y = from.y;
  out.z = from.z;
}

function copyQuat(out: Quat, from: Readonly<Quat>): void {
  out.x = from.x;
  out.y = from.y;
  out.z = from.z;
  out.w = from.w;
}

/** The factory tests pass to createPhysicsPluginWithBackend. */
export const createFakeBackend: PhysicsBackendFactory = (
  options,
  fixedDelta,
): Promise<PhysicsBackend> => Promise.resolve(new FakeBackend(options, fixedDelta));
