/**
 * The Rapier side of Character Controllers (PHY-09; M02 contract §5.3, §5.5 step 8, §6.1, §6.2):
 * the per-Tick move: two KCC passes (own movement
 * from the start pose, then the platform carry with the carrier excluded from where the own pass
 * ended), the lane-locked fallback, collision classification and the downward ground cast.
 *
 * The Rapier backend (stream P1) owns the slot (`RapierSlot`: kinematic body, capsule collider,
 * own and carry KCC) and builds it with the settings of rapier_character_config.ts;
 * `PhysicsBackend.moveCharacter` delegates to
 * {@link moveRapierCharacter} with a {@link RapierCharacterContext}. The KCC filter predicates are
 * created once per slot and read only slot fields (JS caches, invariant P6).
 *
 * Rapier conventions this file relies on (probed with 0.21): `CharacterCollision.normal1` and
 * `ColliderShapeCastHit.normal1` are the obstacle's surface normal pointing toward the character
 * (a floor reports +Y, a wall on +X reports −X); `Collider.handle` is a plain JS property.
 *
 * @module
 */

import type { CharacterMoveRequest, CharacterMoveResult } from "./physics_backend.ts";
import {
  capsuleHalfHeight,
  CEILING_NORMAL_Y,
  CHARACTER_OFFSET,
  GROUND_NORMAL_TOLERANCE,
  ONE_WAY_TOLERANCE,
  WALL_NORMAL_Y,
} from "./rapier_character_config.ts";
import type { RapierCharacterContext, RapierSlot } from "./rapier_slots.ts";
import type {
  CharacterCollision,
  ColliderPredicate,
  KinematicCharacterController,
  RapierShape,
  RapierVector,
} from "./rapier_types.ts";

/**
 * Applied Z up to this fraction of the desired move (or 1 µm) is f32 contact noise, not a slide out of
 * the lane: it is dropped. Measured on lane-aligned floors, ramps and steps: at most 0.25 % (§5.3
 * implementation note); a wall yawed 30° slides about 50 %.
 */
export const LANE_NOISE_RATIO = 0.01;
const LANE_NOISE_MIN = 1e-6;
/** A collision normal with |z| beyond this is not aligned with the lane (floor normals show up to 0.04 of noise). */
export const LANE_NORMAL_Z = 0.05;

const DEG = Math.PI / 180;
const DOWN: RapierVector = { x: 0, y: -1, z: 0 };
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

/** Per-slot move state: predicates built once, the ground-cast capsule and reused vectors. */
class CharacterScratch {
  context: RapierCharacterContext;
  readonly slot: RapierSlot;
  request: CharacterMoveRequest | null = null;
  /** Feet height at the start pose of the current move (origin-relative). */
  feetY = 0;
  shape: RapierShape | null = null;
  shapeHeight = NaN;
  shapeRadius = NaN;
  readonly collision: CharacterCollision;
  readonly start: RapierVector = { x: 0, y: 0, z: 0 };
  /** Where the own pass ended: the carry pass starts there. */
  readonly afterOwn: RapierVector = { x: 0, y: 0, z: 0 };
  readonly desired: RapierVector = { x: 0, y: 0, z: 0 };
  readonly moved: RapierVector = { x: 0, y: 0, z: 0 };
  readonly castOrigin: RapierVector = { x: 0, y: 0, z: 0 };
  /** Own pass and ground cast: the one-way rule (§6.2). */
  readonly ownPredicate: ColliderPredicate;
  /** Carry pass: the one-way rule plus the carrier excluded (§6.1). */
  readonly carryPredicate: ColliderPredicate;

  constructor(context: RapierCharacterContext, slot: RapierSlot) {
    this.context = context;
    this.slot = slot;
    this.collision = new context.rapier.CharacterCollision();
    this.ownPredicate = (candidate) => this.passesOneWayRule(candidate.handle);
    this.carryPredicate = (candidate) => {
      const request = this.request;
      if (request !== null && request.carrier !== null) {
        const owner = this.context.slotOfCollider(candidate.handle);
        if (owner !== undefined && owner.entity === request.carrier) return false;
      }
      return this.passesOneWayRule(candidate.handle);
    };
  }

  /**
   * True when the KCC may collide with `handle`: every collider that is not one-way, and a one-way
   * collider when the request does not ignore one-way colliders right now (rising, dropping
   * through) and the feet start at or above its top minus 0.02 m.
   */
  passesOneWayRule(handle: number): boolean {
    const owner = this.context.slotOfCollider(handle);
    if (owner === undefined || !owner.oneWay) return true;
    const request = this.request;
    if (request !== null && request.ignoreOneWay(handle)) return false;
    return this.feetY >= owner.oneWayTop - ONE_WAY_TOLERANCE;
  }

  /** The ground-cast capsule of the slot's current size (rebuilt when it changes). */
  castShape(): RapierShape {
    const height = this.slot.characterHeight;
    const radius = this.slot.characterRadius;
    if (this.shape === null || height !== this.shapeHeight || radius !== this.shapeRadius) {
      this.shape = new this.context.rapier.Capsule(capsuleHalfHeight(height, radius), radius);
      this.shapeHeight = height;
      this.shapeRadius = radius;
    }
    return this.shape;
  }
}

const scratches = new WeakMap<RapierSlot, CharacterScratch>();

function scratchOf(context: RapierCharacterContext, slot: RapierSlot): CharacterScratch {
  let scratch = scratches.get(slot);
  if (scratch === undefined) {
    scratch = new CharacterScratch(context, slot);
    scratches.set(slot, scratch);
  }
  scratch.context = context;
  return scratch;
}

/**
 * One character move (§5.5 step 8): own pass, carry pass, lane-locked fallback, collision
 * classification and the ground cast, into `out` (every field overwritten). An Entity without a
 * built character (refused, TAE6201) reports a zero move with no contact.
 */
export function moveRapierCharacter(
  context: RapierCharacterContext,
  request: CharacterMoveRequest,
  out: CharacterMoveResult,
): void {
  clearMoveResult(out);
  const slot = context.slotOf(request.entity);
  if (
    slot === undefined || !slot.character || slot.collider === null || slot.kcc === null ||
    slot.carryKcc === null
  ) return;
  const scratch = scratchOf(context, slot);
  const collider = slot.collider;
  const flags = context.rapier.QueryFilterFlags.EXCLUDE_SENSORS;
  const groups = slot.collisionGroups;
  scratch.request = request;
  const start = collider.translation(scratch.start);
  scratch.feetY = start.y - slot.characterHeight / 2;

  // Pass 1: own movement against the whole world (one-way rule active).
  const desired = scratch.desired;
  desired.x = request.desired.x;
  desired.y = request.desired.y;
  desired.z = request.lockZ ? 0 : request.desired.z;
  const kcc = slot.kcc;
  kcc.computeColliderMovement(collider, desired, flags, groups, scratch.ownPredicate);
  const moved = kcc.computedMovement(scratch.moved);
  out.kccGrounded = kcc.computedGrounded();
  const reported = request.lockZ
    ? keepLane(kcc, scratch.collision, moved, desired, out)
    : kcc.numComputedCollisions();
  out.applied.x = moved.x;
  out.applied.y = moved.y;
  out.applied.z = moved.z;
  const groundHandle = classifyCollisions(slot, scratch, reported, out);

  // Pass 2: the carry, carrier excluded (§6.1), from where pass 1 ended: two passes from the same
  // pose each stop at a wall on their own, and their sum would end inside it (§6.1 implementation
  // note). The capsule is moved there for the pass and put back (Rapier moves it in the step).
  const carry = request.carry;
  if (carry.x !== 0 || carry.y !== 0 || carry.z !== 0) {
    desired.x = carry.x;
    desired.y = carry.y;
    desired.z = request.lockZ ? 0 : carry.z;
    const afterOwn = scratch.afterOwn;
    afterOwn.x = start.x + out.applied.x;
    afterOwn.y = start.y + out.applied.y;
    afterOwn.z = start.z + out.applied.z;
    collider.setTranslation(afterOwn);
    const carryKcc = slot.carryKcc;
    carryKcc.computeColliderMovement(collider, desired, flags, groups, scratch.carryPredicate);
    collider.setTranslation(start);
    const carried = carryKcc.computedMovement(scratch.moved);
    if (request.lockZ) keepLane(carryKcc, scratch.collision, carried, desired, null);
    out.applied.x += carried.x;
    out.applied.y += carried.y;
    out.applied.z += carried.z;
  }

  // Ground: the most upward walkable collision, else the downward cast when Rapier says grounded.
  if (groundHandle >= 0) setGround(context, groundHandle, out);
  else if (out.kccGrounded) castGround(context, slot, scratch, out);
  scratch.request = null;
}

/** Overwrites every field of a move result with "no movement, no contact". */
export function clearMoveResult(out: CharacterMoveResult): void {
  out.applied.x = 0;
  out.applied.y = 0;
  out.applied.z = 0;
  out.kccGrounded = false;
  out.ground = null;
  out.groundNormal.x = 0;
  out.groundNormal.y = 1;
  out.groundNormal.z = 0;
  out.groundIsOneWay = false;
  out.groundIsDriven = false;
  out.wallNormalX = 0;
  out.ceiling = false;
  out.laneClamped = false;
}

/**
 * Lane-locked fallback (§5.3): when the KCC's result leaves the lane, use the translation applied
 * before the first collision whose normal is not in the XY plane (Z exactly 0). Returns how many
 * collisions to classify: those before it (it counts as a wall only, set here).
 */
function keepLane(
  kcc: KinematicCharacterController,
  collision: CharacterCollision,
  moved: RapierVector,
  desired: Readonly<RapierVector>,
  out: CharacterMoveResult | null,
): number {
  const count = kcc.numComputedCollisions();
  const noise = Math.max(LANE_NOISE_MIN, LANE_NOISE_RATIO * Math.hypot(desired.x, desired.y));
  if (Math.abs(moved.z) <= noise) {
    moved.z = 0;
    return count;
  }
  if (out !== null) out.laneClamped = true;
  for (let i = 0; i < count; i++) {
    const hit = kcc.computedCollision(i, collision);
    if (hit === null || Math.abs(hit.normal1.z) <= LANE_NORMAL_Z) continue;
    moved.x = hit.translationDeltaApplied.x;
    moved.y = hit.translationDeltaApplied.y;
    moved.z = 0;
    if (out !== null && Math.abs(hit.normal1.y) < WALL_NORMAL_Y) out.wallNormalX = hit.normal1.x;
    return i;
  }
  moved.z = 0;
  return count;
}

/** Walls, ceilings and the most upward walkable collision among the first `count`; returns its collider handle or -1. */
function classifyCollisions(
  slot: RapierSlot,
  scratch: CharacterScratch,
  count: number,
  out: CharacterMoveResult,
): number {
  const minGroundY = walkableNormalY(slot);
  const kcc = slot.kcc!;
  let groundHandle = -1;
  let bestY = -Infinity;
  for (let i = 0; i < count; i++) {
    const hit = kcc.computedCollision(i, scratch.collision);
    if (hit === null || hit.collider === null) continue;
    const normal = hit.normal1;
    if (normal.y >= minGroundY) {
      if (normal.y > bestY) {
        bestY = normal.y;
        groundHandle = hit.collider.handle;
        out.groundNormal.x = normal.x;
        out.groundNormal.y = normal.y;
        out.groundNormal.z = normal.z;
      }
    } else if (Math.abs(normal.y) < WALL_NORMAL_Y) {
      if (Math.abs(normal.x) > Math.abs(out.wallNormalX)) out.wallNormalX = normal.x;
    } else if (normal.y < CEILING_NORMAL_Y) {
      out.ceiling = true;
    }
  }
  return groundHandle;
}

/** cos(slopeLimitDeg) minus the f32 tolerance: the least normal.y that is walkable ground. */
function walkableNormalY(slot: RapierSlot): number {
  return Math.cos(slot.controllerSnapshot.slopeLimitDeg * DEG) - GROUND_NORMAL_TOLERANCE;
}

/** Fills the ground fields from a collider; a collider without a live slot is no ground. */
function setGround(context: RapierCharacterContext, handle: number, out: CharacterMoveResult) {
  const owner = context.slotOfCollider(handle);
  if (owner === undefined) {
    out.groundNormal.x = 0;
    out.groundNormal.y = 1;
    out.groundNormal.z = 0;
    return;
  }
  out.ground = owner.entity;
  out.groundIsOneWay = owner.oneWay;
  out.groundIsDriven = owner.driven;
}

/**
 * §5.5 step 8.2: a downward cast of the capsule from the pose after the move, max distance
 * `snapDistance + 2 × offset`, same groups and one-way rule, own collider excluded (the carrier is
 * not); its hit counts when walkable. Rapier reports the ground collision only on some Ticks.
 */
function castGround(
  context: RapierCharacterContext,
  slot: RapierSlot,
  scratch: CharacterScratch,
  out: CharacterMoveResult,
): void {
  const origin = scratch.castOrigin;
  origin.x = scratch.start.x + out.applied.x;
  origin.y = scratch.start.y + out.applied.y;
  origin.z = scratch.start.z + out.applied.z;
  const hit = context.world.castShape(
    origin,
    IDENTITY,
    DOWN,
    scratch.castShape(),
    0,
    slot.controllerSnapshot.snapDistance + 2 * CHARACTER_OFFSET,
    true,
    context.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
    slot.collisionGroups,
    slot.collider ?? undefined,
    undefined,
    scratch.ownPredicate,
  );
  if (hit === null) return;
  const normal = hit.normal1;
  if (normal.y < walkableNormalY(slot)) return;
  out.groundNormal.x = normal.x;
  out.groundNormal.y = normal.y;
  out.groundNormal.z = normal.z;
  setGround(context, hit.collider.handle, out);
}
