/**
 * The fake backend's characters (M02 contract §15.4, §16.2): a per-scene table of character
 * positions and sizes, and an allocation-free resolution of {@link CharacterMoveRequest}s against
 * the flat ground and the AABB boxes of a {@link FakeScene}. The feel state machine, the system
 * tests and the PERF-05 gate run on it without Rapier.
 *
 * The capsule is approximated by its bounding box (half extents radius, height / 2, radius). A move
 * is swept per axis (X, then Z unless lane-locked, then Y), each axis clamped against the boxes the
 * character overlaps on the other two axes. One-way boxes block only downward movement of feet
 * that start at or above their top minus 0.02 m, unless the request's predicate ignores them
 * (§6.2); sensors never block. Downward moves snap to a support within `snapDistance`. There is
 * no autostep and there are no slopes: those are Rapier-only behaviours (§5.3).
 *
 * The fake backend (`fake_backend.ts`, stream P1) wires the table: `syncEntity` calls
 * {@link syncFakeCharacter} for Entities with `characterController`, `removeEntity` calls
 * {@link removeFakeCharacter}, `setCharacterNextPosition` calls {@link setFakeCharacterPosition},
 * `readBody` answers characters through {@link readFakeCharacterPosition}, and `moveCharacter`
 * calls {@link moveFakeCharacter}. Box indexes are the fake's collider ids.
 *
 * @module
 */

import type { ComponentData, EntityId, Vec3 } from "@toyart/core";
import type { CharacterMoveRequest, CharacterMoveResult } from "../backend/physics_backend.ts";
import type { CharacterController } from "../components/character_controller.ts";
import { FloatVec3 } from "../sync/float_vectors.ts";
import type { FakeBox, FakeScene } from "./fake_backend.ts";

/** One character of the fake (origin-relative capsule center). */
export interface FakeCharacter {
  readonly entity: EntityId;
  height: number;
  radius: number;
  snapDistance: number;
  readonly position: Vec3;
}

/** Overlap tolerance: touching faces do not overlap. */
const EPSILON = 1e-9;
/** Feet within this of a support count as grounded. */
const SUPPORT_EPSILON = 1e-7;
/** One-way tolerance of §6.2, m. */
const ONE_WAY_TOLERANCE = 0.02;

const tables = new WeakMap<FakeScene, Map<EntityId, FakeCharacter>>();

/** The character table of `scene` (created on first use). */
export function fakeCharacters(scene: FakeScene): Map<EntityId, FakeCharacter> {
  let table = tables.get(scene);
  if (table === undefined) {
    table = new Map();
    tables.set(scene, table);
  }
  return table;
}

/**
 * Creates the character at `position` (origin-relative capsule center) on first sight, else
 * updates its size knobs (the position is moved only by {@link setFakeCharacterPosition}).
 */
export function syncFakeCharacter(
  scene: FakeScene,
  entity: EntityId,
  data: Readonly<ComponentData<typeof CharacterController>>,
  position: Readonly<Vec3>,
): FakeCharacter {
  const table = fakeCharacters(scene);
  let character = table.get(entity);
  if (character === undefined) {
    character = {
      entity,
      height: data.height,
      radius: data.radius,
      snapDistance: data.snapDistance,
      position: new FloatVec3(position.x, position.y, position.z),
    };
    table.set(entity, character);
    return character;
  }
  character.height = data.height;
  character.radius = data.radius;
  character.snapDistance = data.snapDistance;
  return character;
}

/** Forgets a character (no-op when unknown). */
export function removeFakeCharacter(scene: FakeScene, entity: EntityId): void {
  tables.get(scene)?.delete(entity);
}

/** Moves a character at once (next position and teleport alike: the fake steps nothing). */
export function setFakeCharacterPosition(
  scene: FakeScene,
  entity: EntityId,
  position: Readonly<Vec3>,
): void {
  const character = tables.get(scene)?.get(entity);
  if (character === undefined) return;
  character.position.x = position.x;
  character.position.y = position.y;
  character.position.z = position.z;
}

/** Reads a character's position into `out`; false when the Entity is not a fake character. */
export function readFakeCharacterPosition(scene: FakeScene, entity: EntityId, out: Vec3): boolean {
  const character = tables.get(scene)?.get(entity);
  if (character === undefined) return false;
  out.x = character.position.x;
  out.y = character.position.y;
  out.z = character.position.z;
  return true;
}

/**
 * Per-move state of the sweep (module scratch). Every number the helpers below exchange goes
 * through these fields: a fractional number passed to or returned from a call V8 does not inline
 * is boxed, and the fake must not allocate (PERF-05 gate).
 */
const sweep = {
  /** Center during the sweep (not named x, y, z: no shape shared with Vec3 literals). */
  cx: 0,
  cy: 0,
  cz: 0,
  hx: 0,
  hy: 0,
  /** Feet height at the start pose (one-way rule). */
  startFeet: 0,
  /** Input of clampAxis / clampVertical: the wanted delta; output: the allowed delta. */
  delta: 0,
  /** Input of the support queries: the probe point (x, z) and feet height. */
  probeX: 0,
  probeZ: 0,
  probeFeet: 0,
  /** Output of highestSupportBelow: the top of the highest support (-Infinity for none). */
  support: 0,
  /** Snap distance of the current character. */
  snap: 0,
  blockedX: 0,
  blockedUp: false,
  landed: false,
};

/** Resolve one character move against `scene` into `out` (every field overwritten). */
export function moveFakeCharacter(
  scene: FakeScene,
  request: CharacterMoveRequest,
  out: CharacterMoveResult,
): void {
  clearResult(out);
  const character = tables.get(scene)?.get(request.entity);
  if (character === undefined) return;
  const start = character.position;
  sweep.hx = character.radius;
  sweep.hy = character.height / 2;
  sweep.snap = character.snapDistance;
  sweep.startFeet = start.y - sweep.hy;

  // Own pass: the whole scene, one-way rule active, snap when not moving up.
  sweepFrom(scene, start, request.desired, request.lockZ, -1, request);
  if (request.desired.y <= 0 && !sweep.landed) snapDown(scene, request);
  out.applied.x = sweep.cx - start.x;
  out.applied.y = sweep.cy - start.y;
  out.applied.z = sweep.cz - start.z;
  if (sweep.blockedX !== 0) out.wallNormalX = -sweep.blockedX;
  out.ceiling = sweep.blockedUp;

  // Ground under the feet after the own pass (like Rapier's computedGrounded of the own KCC).
  sweep.probeX = sweep.cx;
  sweep.probeZ = sweep.cz;
  sweep.probeFeet = sweep.cy - sweep.hy;
  const support = findSupport(scene, request);
  if (support !== -2) {
    out.kccGrounded = true;
    if (support >= 0) {
      const box = scene.boxes[support]!;
      out.ground = box.entity;
      out.groundIsOneWay = box.oneWay;
      out.groundIsDriven = box.driven;
    }
  }

  // Carry pass: same start pose, carrier excluded, no snap (§6.1).
  const carry = request.carry;
  if (carry.x !== 0 || carry.y !== 0 || carry.z !== 0) {
    sweepFrom(scene, start, carry, request.lockZ, carrierBox(scene, request.carrier), request);
    out.applied.x += sweep.cx - start.x;
    out.applied.y += sweep.cy - start.y;
    out.applied.z += sweep.cz - start.z;
  }
}

/** Sweeps `delta` from `start` per axis into `sweep` (skipping box `skip`). */
function sweepFrom(
  scene: FakeScene,
  start: Readonly<Vec3>,
  delta: Readonly<Vec3>,
  lockZ: boolean,
  skip: number,
  request: CharacterMoveRequest,
): void {
  sweep.cx = start.x;
  sweep.cy = start.y;
  sweep.cz = start.z;
  sweep.blockedX = 0;
  sweep.blockedUp = false;
  sweep.landed = false;
  sweep.delta = delta.x;
  clampAxis(scene, 0, skip);
  sweep.cx += sweep.delta;
  if (!lockZ) {
    sweep.delta = delta.z;
    clampAxis(scene, 2, skip);
    sweep.cz += sweep.delta;
  }
  sweep.delta = delta.y;
  clampVertical(scene, skip, request);
  sweep.cy += sweep.delta;
}

/** Horizontal axis (0 = X, 2 = Z): `sweep.delta` cut to the part allowed before the first solid box. */
function clampAxis(scene: FakeScene, axis: 0 | 2, skip: number): void {
  const delta = sweep.delta;
  if (delta === 0) return;
  const h = sweep.hx;
  const center = axis === 0 ? sweep.cx : sweep.cz;
  let allowed = delta;
  for (let i = 0; i < scene.boxCount; i++) {
    const box = scene.boxes[i]!;
    if (i === skip || box.sensor || box.oneWay) continue;
    if (!overlapsY(box) || !overlapsOther(box, axis)) continue;
    const min = axis === 0 ? box.min.x : box.min.z;
    const max = axis === 0 ? box.max.x : box.max.z;
    if (delta > 0 && min >= center + h - EPSILON) {
      const limit = Math.max(0, min - (center + h));
      if (limit < allowed) {
        allowed = limit;
        if (axis === 0) sweep.blockedX = 1;
      }
    } else if (delta < 0 && max <= center - h + EPSILON) {
      const limit = Math.min(0, max - (center - h));
      if (limit > allowed) {
        allowed = limit;
        if (axis === 0) sweep.blockedX = -1;
      }
    }
  }
  sweep.delta = allowed;
}

/** Vertical axis on `sweep.delta`: landing on supports going down, ceilings going up. */
function clampVertical(scene: FakeScene, skip: number, request: CharacterMoveRequest): void {
  const delta = sweep.delta;
  if (delta === 0) return;
  sweep.probeX = sweep.cx;
  sweep.probeZ = sweep.cz;
  if (delta < 0) {
    sweep.probeFeet = sweep.cy - sweep.hy;
    highestSupportBelow(scene, skip, request);
    const limit = Math.min(0, sweep.support - sweep.probeFeet);
    if (limit > delta) {
      sweep.landed = true;
      sweep.delta = limit;
    }
    return;
  }
  const head = sweep.cy + sweep.hy;
  let allowed = delta;
  for (let i = 0; i < scene.boxCount; i++) {
    const box = scene.boxes[i]!;
    if (i === skip || box.sensor || box.oneWay) continue;
    if (!overlapsXZ(box) || box.min.y < head - EPSILON) continue;
    const limit = Math.max(0, box.min.y - head);
    if (limit < allowed) {
      allowed = limit;
      sweep.blockedUp = true;
    }
  }
  sweep.delta = allowed;
}

/** Snap-to-ground: a support within `snapDistance` below the swept feet pulls the character down. */
function snapDown(scene: FakeScene, request: CharacterMoveRequest): void {
  if (!(sweep.snap > 0)) return;
  sweep.probeX = sweep.cx;
  sweep.probeZ = sweep.cz;
  sweep.probeFeet = sweep.cy - sweep.hy;
  highestSupportBelow(scene, -1, request);
  const feet = sweep.probeFeet;
  if (sweep.support > feet - sweep.snap - EPSILON && sweep.support <= feet) {
    sweep.cy += sweep.support - feet;
  }
}

/** `sweep.support` := top of the highest support (ground plane or box) at or below the probe feet under the probe point. */
function highestSupportBelow(scene: FakeScene, skip: number, request: CharacterMoveRequest): void {
  const feet = sweep.probeFeet;
  let best = scene.groundY <= feet + EPSILON ? scene.groundY : -Infinity;
  for (let i = 0; i < scene.boxCount; i++) {
    const box = scene.boxes[i]!;
    if (i === skip || !isSupport(box, i, request)) continue;
    const top = box.max.y;
    if (top > feet + EPSILON || !overlapsXZ(box)) continue;
    if (top > best) best = top;
  }
  sweep.support = best;
}

/** Index of the box the probe feet rest on (within 1e-7), -1 for the ground plane, -2 for none. */
function findSupport(scene: FakeScene, request: CharacterMoveRequest): number {
  const feet = sweep.probeFeet;
  let found = Math.abs(feet - scene.groundY) <= SUPPORT_EPSILON ? -1 : -2;
  let bestTop = found === -1 ? scene.groundY : -Infinity;
  for (let i = 0; i < scene.boxCount; i++) {
    const box = scene.boxes[i]!;
    if (!isSupport(box, i, request) || !overlapsXZ(box)) continue;
    if (Math.abs(feet - box.max.y) <= SUPPORT_EPSILON && box.max.y >= bestTop) {
      bestTop = box.max.y;
      found = i;
    }
  }
  return found;
}

/** Solid boxes support; one-way boxes only for feet that started above them, unless ignored. */
function isSupport(box: FakeBox, index: number, request: CharacterMoveRequest): boolean {
  if (box.sensor) return false;
  if (!box.oneWay) return true;
  if (request.ignoreOneWay(index)) return false;
  return sweep.startFeet >= box.max.y - ONE_WAY_TOLERANCE;
}

function overlapsY(box: FakeBox): boolean {
  return sweep.cy - sweep.hy < box.max.y - EPSILON && sweep.cy + sweep.hy > box.min.y + EPSILON;
}

function overlapsOther(box: FakeBox, axis: 0 | 2): boolean {
  const h = sweep.hx;
  if (axis === 0) return sweep.cz - h < box.max.z - EPSILON && sweep.cz + h > box.min.z + EPSILON;
  return sweep.cx - h < box.max.x - EPSILON && sweep.cx + h > box.min.x + EPSILON;
}

/** Does the box overlap the character's footprint at the probe point? */
function overlapsXZ(box: FakeBox): boolean {
  const h = sweep.hx;
  const x = sweep.probeX;
  const z = sweep.probeZ;
  return x - h < box.max.x - EPSILON && x + h > box.min.x + EPSILON &&
    z - h < box.max.z - EPSILON && z + h > box.min.z + EPSILON;
}

/** Index of the carrier's box, -1 when none. */
function carrierBox(scene: FakeScene, carrier: EntityId | null): number {
  if (carrier === null) return -1;
  for (let i = 0; i < scene.boxCount; i++) {
    if (scene.boxes[i]!.entity === carrier) return i;
  }
  return -1;
}

function clearResult(out: CharacterMoveResult): void {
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
