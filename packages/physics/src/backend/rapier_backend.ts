/**
 * The Rapier implementation of {@link PhysicsBackend} (M02 contract §4.7, §4.11, §7.2, §7.5,
 * §16.2): the Rapier World, its one auto-draining EventQueue and one hooks object, the slot map,
 * the one `stepRapier()` (always `world.step(eventQueue, hooks)`), settle, reset, origin shifts and
 * failure recovery. Bodies, shapes, joints, queries, events, one-way hooks and the debug view live
 * in the neighbouring `rapier_*.ts` files; `moveCharacter` delegates to `rapier_character.ts`.
 *
 * @module
 */

import { freezeRapierSlot } from "./rapier_freeze.ts";
import type {
  Entity,
  EntityId,
  Logger,
  Perspective,
  PerspectiveState,
  Quat,
  Vec3,
  World,
} from "@toyart/core";
import { getLogger } from "@toyart/core";
import { LayerTable } from "../collision_layers.ts";
import { physicsErrors } from "../physics_errors.ts";
import type { ResolvedPhysicsOptions } from "../physics_options.ts";
import type { QueryShape } from "../physics_world.ts";
import { desiredSlotKind, type SlotRecord } from "../sync/slot_record.ts";
import { reserveEventCapacity } from "../sync/event_buffers.ts";
import { trackedOrigin } from "../sync/origin_shift.ts";
import { zeroLocked } from "../sync/axis_locks.ts";
import { loadRapier } from "./load_rapier.ts";
import type {
  BackendHit,
  BackendStats,
  CharacterMoveRequest,
  CharacterMoveResult,
  DebugVisitor,
  PhysicsBackend,
  PhysicsBackendFactory,
  PhysicsEventBuffers,
} from "./physics_backend.ts";
import { OneWayHooks, verticalBounds } from "./one_way.ts";
import { buildSlot, destroySlot } from "./rapier_bodies.ts";
import { moveRapierCharacter } from "./rapier_character.ts";
import { visitRapierDebug } from "./rapier_debug.ts";
import { PAIR_KEY_FACTOR, RapierEventTracker } from "./rapier_events.ts";
import type { RapierCounts, RapierHost } from "./rapier_host.ts";
import { RapierQueries } from "./rapier_queries.ts";
import { type RapierCharacterContext, RapierSlot } from "./rapier_slots.ts";
import type { EventQueue, RapierModule, RapierWorld, RigidBody } from "./rapier_types.ts";
import { updateSlot } from "./rapier_update.ts";
import { ImpulseQueue } from "../sync/impulse_queue.ts";
import { driveBody, fillOneWayCache, holdDrivenBody } from "./rapier_drive.ts";

/** Creates a ready Rapier backend: loads Rapier (load_rapier.ts) and creates the World. */
export const createRapierBackend: PhysicsBackendFactory = async (
  options,
  fixedDelta,
): Promise<PhysicsBackend> => {
  let rapier: RapierModule;
  try {
    rapier = await loadRapier();
  } catch (cause) {
    throw physicsErrors.rapierLoadFailed({
      reason: cause instanceof Error ? cause.message : String(cause),
      cause,
    });
  }
  return new RapierBackend(rapier, options, fixedDelta);
};

const bounds = { min: 0, max: 0 };
const scratchVector: Vec3 = { x: 0, y: 0, z: 0 };
const scratchPosition: Vec3 = { x: 0, y: 0, z: 0 };
const scratchRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };

/** The Rapier backend. One per Game; reset() and recover() replace its Rapier World. */
export class RapierBackend implements PhysicsBackend, RapierHost, RapierCharacterContext {
  readonly ready = true;
  readonly rapier: RapierModule;
  readonly layers: LayerTable;
  readonly slots = new Map<EntityId, RapierSlot>();
  readonly counts: RapierCounts = { bodies: 0, colliders: 0, characters: 0, joints: 0, oneWay: 0 };
  readonly stats: BackendStats = {
    bodies: 0,
    awakeBodies: 0,
    colliders: 0,
    characters: 0,
    joints: 0,
    stepMs: 0,
    steps: 0,
  };
  readonly timestep: number;
  log: Logger = getLogger("physics");
  readonly #options: ResolvedPhysicsOptions;
  readonly #colliderSlots = new Map<number, RapierSlot>();
  /** Dense list of slots in creation order (swap-remove), iterated by index every Tick. */
  readonly #slotList: RapierSlot[] = [];
  readonly #events: RapierEventTracker;
  readonly #hooks: OneWayHooks;
  readonly #queries: RapierQueries;
  readonly #impulses = new ImpulseQueue();
  readonly createdAsleep: RapierSlot[] = [];
  readonly #warnedNoBody = new Set<EntityId>();
  readonly #slotOfCollider = (handle: number): RapierSlot | undefined =>
    this.#colliderSlots.get(handle);
  readonly #slotOfEntity = (entity: EntityId): RapierSlot | undefined => this.slots.get(entity);
  #world: RapierWorld;
  #queue: EventQueue;
  #anchor: RigidBody | null = null;
  #ecs: World | null = null;
  /** The origin the bodies are built for (the physics Resource's tracker, §7.2). */
  #originSource: { readonly position: Readonly<Vec3> } | null = null;
  #perspectiveResource: PerspectiveState | null = null;
  #gravity: Readonly<Vec3>;
  /** A body moved outside a step since the last refreshOneWayTops(): its colliders lag behind. */
  #bodyMoved = false;
  /** TAE6006 is logged once per Game. */
  #pairKeyWarned = false;

  constructor(rapier: RapierModule, options: ResolvedPhysicsOptions, fixedDelta: number) {
    this.rapier = rapier;
    this.#options = options;
    this.layers = new LayerTable(options.layers, options.ignoredLayerPairs);
    this.timestep = Math.fround(fixedDelta);
    this.#gravity = options.gravity;
    this.#world = this.#createWorld();
    this.#queue = new rapier.EventQueue(true);
    this.#events = new RapierEventTracker(this.#slotOfCollider);
    this.#hooks = new OneWayHooks(this.#slotOfCollider, rapier.SolverFlags);
    this.#queries = new RapierQueries(this);
  }

  #createWorld(): RapierWorld {
    const g = this.#gravity;
    const world = new this.rapier.World({ x: g.x, y: g.y, z: g.z });
    world.timestep = this.timestep;
    world.numSolverIterations = this.#options.solverIterations;
    return world;
  }

  // --- RapierHost / RapierCharacterContext -------------------------------------------------

  get world(): RapierWorld {
    return this.#world;
  }

  get events(): PhysicsEventBuffers {
    return this.#events.buffers;
  }

  get origin(): Readonly<Vec3> {
    return this.#originSource?.position ?? ZERO;
  }

  get perspective(): Perspective {
    return this.#perspectiveResource?.current ?? "full3d";
  }

  get perspectiveVersion(): number {
    return this.#perspectiveResource?.version ?? 0;
  }

  /** Raw active pairs (tests). */
  get activePairs(): number {
    return this.#events.activePairs;
  }

  /** The one hooks object passed to every step (tests). */
  get hooks(): OneWayHooks {
    return this.#hooks;
  }

  isAlive(entity: EntityId): boolean {
    const ecs = this.#ecs;
    if (ecs === null) return false;
    const found = ecs.get(entity);
    return found !== undefined && ecs.isAlive(found);
  }

  hasBodyComponents(entity: EntityId): boolean {
    return this.#ecs?.get(entity)?.rigidBody !== undefined;
  }

  anchorBody(): RigidBody {
    if (this.#anchor === null) {
      this.#anchor = this.#world.createRigidBody(this.rapier.RigidBodyDesc.fixed());
    }
    return this.#anchor;
  }

  slotOf(entity: EntityId): RapierSlot | undefined {
    return this.slots.get(entity);
  }

  slotOfCollider(handle: number): RapierSlot | undefined {
    return this.#colliderSlots.get(handle);
  }

  registerCollider(slot: RapierSlot): void {
    const collider = slot.collider!;
    this.#colliderSlots.set(collider.handle, slot);
    slot.sensor = collider.isSensor();
    const data = this.#ecs?.get(slot.entity)?.collider;
    slot.oneWay = data?.oneWay ?? false;
    slot.contactEvents = data?.contactEvents ?? false;
    if (slot.oneWay) {
      this.counts.oneWay++;
      this.#refreshTop(slot);
    }
    reserveEventCapacity(this.#events.buffers, 2 * this.#colliderSlots.size);
  }

  markBodyMoved(): void {
    this.#bodyMoved = true;
  }

  contactEventsTurnedOff(slot: RapierSlot): void {
    this.#events.synthesizeContactExits(slot, this.#slotOfEntity);
  }

  // --- PhysicsBackend ------------------------------------------------------------------------

  attach(world: World, log: Logger): void {
    this.#ecs = world;
    this.log = log;
    this.#originSource = trackedOrigin(world);
    this.#perspectiveResource = world.resource("perspective");
  }

  record(entity: EntityId): SlotRecord | undefined {
    return this.slots.get(entity);
  }

  oneWayTop(collider: number): number {
    const slot = this.#colliderSlots.get(collider);
    return slot !== undefined && slot.oneWay ? slot.oneWayTop : Number.NaN;
  }

  syncEntity(entity: Entity): void {
    const desired = desiredSlotKind(entity);
    let slot = this.slots.get(entity.id);
    if (desired === "none") {
      if (slot !== undefined) this.removeEntity(entity.id, true);
      return;
    }
    if (slot !== undefined && slot.needsRebuild(entity, desired)) {
      this.removeEntity(entity.id, true);
      slot = undefined;
    }
    if (slot === undefined) {
      if (entity.id >= PAIR_KEY_FACTOR && !this.#pairKeyWarned) {
        this.#pairKeyWarned = true; // §4.8 rule 7: pair keys are unique below 2^26
        this.log.error(
          physicsErrors.entityIdBeyondPairKeys({ entity: entity.id, limit: PAIR_KEY_FACTOR }),
        );
      }
      slot = new RapierSlot(entity.id);
      slot.listIndex = this.#slotList.length;
      this.#slotList.push(slot);
      this.slots.set(entity.id, slot);
      buildSlot(this, slot, entity);
      return;
    }
    if (slot.kind !== "refused") updateSlot(this, slot, entity);
  }

  removeEntity(entity: EntityId, alive: boolean): void {
    const slot = this.slots.get(entity);
    if (slot === undefined) return;
    // The slot leaves every map first: nothing resolves its Rapier objects again (§4.7).
    this.slots.delete(entity);
    if (slot.collider !== null) this.#colliderSlots.delete(slot.collider.handle);
    const last = this.#slotList.pop()!;
    if (last !== slot) {
      this.#slotList[slot.listIndex] = last;
      last.listIndex = slot.listIndex;
    }
    slot.listIndex = -1;
    this.#events.synthesizeExits(slot, alive);
    destroySlot(this, slot);
  }

  setDrivenTarget(entity: EntityId, position: Readonly<Vec3>, rotation: Readonly<Quat>): void {
    const slot = this.slots.get(entity);
    if (slot === undefined || !slot.driven) return;
    copyVec(slot.previousTarget, slot.target);
    copyQuat(slot.previousTargetRotation, slot.targetRotation);
    copyVec(slot.target, position);
    copyQuat(slot.targetRotation, rotation);
  }

  readDrivenPoses(entity: EntityId, c0: Vec3, q0: Quat, c1: Vec3, q1: Quat): boolean {
    const slot = this.slots.get(entity);
    if (slot === undefined || !slot.driven) return false;
    copyVec(c0, slot.previousTarget);
    copyQuat(q0, slot.previousTargetRotation);
    copyVec(c1, slot.target);
    copyQuat(q1, slot.targetRotation);
    return true;
  }

  refreshOneWayTops(): void {
    // Rapier copies a body's pose to its colliders only inside a step: without this, the first
    // character move after a teleport or a Recenter starts from the old capsule pose.
    if (this.#bodyMoved) {
      this.#bodyMoved = false;
      this.#world.propagateModifiedBodyPositionsToColliders();
    }
    if (this.counts.oneWay === 0) return;
    // Every one-way collider: driven bodies move each step, static ones move by teleport (§4.6).
    const list = this.#slotList;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      if (slot.oneWay) this.#refreshTop(slot);
    }
  }

  #refreshTop(slot: RapierSlot): void {
    const collider = slot.collider!;
    collider.translation(scratchPosition);
    collider.rotation(scratchRotation);
    slot.oneWayTop = verticalBounds(slot, scratchPosition, scratchRotation, bounds).max;
  }

  moveCharacter(request: CharacterMoveRequest, out: CharacterMoveResult): void {
    moveRapierCharacter(this, request, out);
  }

  setCharacterNextPosition(entity: EntityId, position: Readonly<Vec3>): void {
    const slot = this.slots.get(entity);
    if (slot !== undefined && slot.character && slot.body !== null) {
      slot.body.setNextKinematicTranslation(position);
    }
  }

  queueImpulse(entity: EntityId, impulse: Readonly<Vec3>): void {
    this.#impulses.push(entity, 0, impulse);
  }

  queueVelocity(entity: EntityId, velocity: Readonly<Vec3>): void {
    this.#impulses.push(entity, 1, velocity);
  }

  step(): void {
    this.#applyImpulses();
    const list = this.#slotList;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      if (slot.driven) driveBody(slot, this.timestep);
    }
    this.#stepRapier();
  }

  settle(): void {
    const list = this.#slotList;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      if (slot.driven) holdDrivenBody(slot);
    }
    this.#stepRapier();
  }

  /** The only path to world.step: always with the event queue and the hooks object (§4.11). */
  #stepRapier(): void {
    const world = this.#world;
    const g = this.#ecs?.resource("physics").gravity ?? this.#gravity;
    if (world.gravity.x !== g.x || world.gravity.y !== g.y || world.gravity.z !== g.z) {
      world.gravity = { x: g.x, y: g.y, z: g.z };
    }
    if (this.counts.oneWay > 0) fillOneWayCache(this.#slotList);
    this.#hooks.step++;
    const started = performance.now(); // diagnostics only: M02 §4.5 exception to invariant 4
    world.step(this.#queue, this.#hooks);
    if (this.createdAsleep.length > 0) this.#resleepCreatedAsleep();
    this.stats.stepMs = performance.now() - started;
    this.stats.steps++;
    this.#events.drain(this.#queue);
    this.#hooks.endStep();
    this.#updateStats();
  }

  /**
   * `rigidBody.startAsleep` (§4.3): Rapier wakes both bodies of a contact pair in the step that
   * first finds it, so a pile of blocks created asleep and touching each other (or the ground)
   * wakes in its first step. Right after that step, every such body that nothing pushed since its
   * creation is stopped and put back to sleep where that step left it (at most one step of
   * gravity from its creation pose; writeback still records that pose once). Moving it back
   * would change its contacts and wake the pile again in the next step; left in place, later
   * steps find the same pairs in contact and it sleeps until something disturbs it.
   */
  #resleepCreatedAsleep(): void {
    const created = this.createdAsleep;
    for (let i = 0; i < created.length; i++) {
      const slot = created[i];
      const body = slot.body;
      if (!slot.sleepPending || body === null || !slot.dynamic) continue;
      slot.sleepPending = false;
      if (body.isSleeping()) continue;
      body.sleep();
      slot.poseUnread = true;
    }
    created.length = 0;
  }

  #applyImpulses(): void {
    const queue = this.#impulses;
    for (let i = 0; i < queue.count; i++) {
      const entity = queue.entity(i);
      const slot = this.slots.get(entity);
      if (slot === undefined || !slot.dynamic || slot.body === null) {
        this.#warnNoBody(entity, queue.kind(i) === 0 ? "applyImpulse()" : "applyKnockback()");
        continue;
      }
      queue.vector(i, scratchVector);
      zeroLocked(scratchVector, slot.lockTranslation);
      slot.sleepPending = false;
      if (queue.kind(i) === 0) slot.body.applyImpulse(scratchVector, true);
      else slot.body.setLinvel(scratchVector, true);
    }
    queue.clear();
  }

  #warnNoBody(entity: EntityId, helper: string): void {
    if (this.#warnedNoBody.has(entity)) return;
    this.#warnedNoBody.add(entity);
    this.log.warn(physicsErrors.noPhysicsBody({ entity, helper }));
  }

  #updateStats(): void {
    const stats = this.stats;
    let awake = 0;
    const list = this.#slotList;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      if (slot.dynamic && slot.body !== null && !slot.body.isSleeping()) awake++;
    }
    stats.awakeBodies = awake;
    stats.bodies = this.counts.bodies;
    stats.colliders = this.counts.colliders;
    stats.characters = this.counts.characters;
    stats.joints = this.counts.joints;
  }

  reset(): void {
    this.#queue.free();
    this.#world.free();
    this.#replaceWorld();
  }

  recover(): void {
    // The World is poisoned: never call into it again (free() would throw too).
    this.#events.synthesizeAllExits();
    this.#replaceWorld();
  }

  #replaceWorld(): void {
    this.slots.clear();
    this.#colliderSlots.clear();
    this.#slotList.length = 0;
    this.#anchor = null;
    this.#hooks.clear();
    this.#events.clearRaw();
    this.#impulses.clear();
    this.createdAsleep.length = 0;
    this.#bodyMoved = false;
    this.counts.bodies = this.counts.colliders = this.counts.characters = 0;
    this.counts.joints = this.counts.oneWay = 0;
    this.stats.steps = 0;
    this.#world = this.#createWorld();
    this.#queue = new this.rapier.EventQueue(true);
    this.#updateStats();
  }

  setFrozen(entity: EntityId, frozen: boolean): boolean {
    return freezeRapierSlot(this.slots.get(entity), frozen);
  }

  shiftOrigin(delta: Readonly<Vec3>): void {
    this.#bodyMoved = true;
    const list = this.#slotList;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      // M13 §6.2: moving the static colliders wakes the bodies resting on them; sleepers go back
      // to sleep right after the next step, like bodies created asleep.
      if (slot.dynamic && !slot.sleepPending && slot.body?.isSleeping() === true) {
        slot.sleepPending = true;
        this.createdAsleep.push(slot);
      }
      shiftSlot(slot, delta);
    }
    if (this.#anchor !== null) shiftBody(this.#anchor, delta);
  }

  readBody(
    entity: EntityId,
    outPosition: Vec3,
    outRotation: Quat,
    outVelocity: Vec3,
    outAngular: Vec3,
  ): boolean {
    const slot = this.slots.get(entity);
    const body = slot?.body;
    if (slot === undefined || body === undefined || body === null) return false;
    if (slot.dynamic && body.isSleeping() && !slot.poseUnread) return false;
    slot.poseUnread = false;
    body.translation(outPosition);
    body.rotation(outRotation);
    body.linvel(outVelocity);
    body.angvel(outAngular);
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
    return this.#queries.castRay(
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
    return this.#queries.castShape(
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
    return this.#queries.overlap(shape, position, mask, exclude, includeSensors, out);
  }

  visitDebug(visitor: DebugVisitor, maxContacts: number): void {
    visitRapierDebug(this, visitor, maxContacts);
  }

  dispose(): void {
    try {
      this.#queue.free();
      this.#world.free();
    } catch {
      // A poisoned World cannot be freed; dropping the references is all that is left.
    }
    this.slots.clear();
    this.#colliderSlots.clear();
    this.#slotList.length = 0;
  }
}

const ZERO: Readonly<Vec3> = Object.freeze({ x: 0, y: 0, z: 0 });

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

function shiftBody(body: RigidBody, delta: Readonly<Vec3>): void {
  body.translation(scratchPosition);
  scratchPosition.x += delta.x;
  scratchPosition.y += delta.y;
  scratchPosition.z += delta.z;
  body.setTranslation(scratchPosition, false);
}

/** Floating Origin shift of one slot: pose, kinematic next pose, targets and one-way top (§7.2). */
function shiftSlot(slot: RapierSlot, delta: Readonly<Vec3>): void {
  if (slot.body !== null) {
    shiftBody(slot.body, delta);
    if (slot.character) slot.body.setNextKinematicTranslation(scratchPosition);
  } else if (slot.collider !== null) {
    slot.collider.translation(scratchPosition);
    scratchPosition.x += delta.x;
    scratchPosition.y += delta.y;
    scratchPosition.z += delta.z;
    slot.collider.setTranslation(scratchPosition);
  }
  for (const target of [slot.target, slot.previousTarget]) {
    target.x += delta.x;
    target.y += delta.y;
    target.z += delta.z;
  }
  if (slot.oneWay) slot.oneWayTop += delta.y;
}
