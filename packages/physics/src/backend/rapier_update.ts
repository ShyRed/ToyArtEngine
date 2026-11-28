/**
 * The per-Tick comparison of a built slot with its Components (M02 contract §4.3, §4.7): Axis Lock
 * and lane changes, body and collider properties set in place, KCC knobs, external writes to
 * `transform` (teleport) and velocities, and joints. Structural changes never get here: the backend
 * rebuilds the slot instead (`SlotRecord.needsRebuild`).
 *
 * @module
 */

import { type Entity, type Quat, quat } from "@toyart/core";
import {
  type AxisFlags,
  bodyAxisLocks,
  characterLocksZ,
  noAxisFlags,
  zeroLocked,
} from "../sync/axis_locks.ts";
import { toPhysicsPosition, toWorldPosition } from "../sync/origin_convert.ts";
import { setBodyVelocities, staticPose } from "./rapier_bodies.ts";
import { activeEvents, combineRule } from "./rapier_collider_desc.ts";
import type { RapierHost } from "./rapier_host.ts";
import { syncJoint } from "./rapier_joints.ts";
import { configureCharacterControllers } from "./rapier_character_config.ts";
import type { RapierSlot } from "./rapier_slots.ts";
import type { RapierVector } from "./rapier_types.ts";

const scratchTranslation = noAxisFlags();
const scratchRotationLocks = noAxisFlags();
const scratchPosition: RapierVector = { x: 0, y: 0, z: 0 };
const scratchRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
const scratchVelocity: RapierVector = { x: 0, y: 0, z: 0 };
const scratchWorld: RapierVector = { x: 0, y: 0, z: 0 };

function sameFlags(a: Readonly<AxisFlags>, b: Readonly<AxisFlags>): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function copyFlags(out: AxisFlags, from: Readonly<AxisFlags>): void {
  out.x = from.x;
  out.y = from.y;
  out.z = from.z;
}

/** Bring a built (not refused) slot in line with its Components; allocation-free. */
export function updateSlot(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const transform = entity.transform!;
  if (slot.character) {
    updateCharacter(host, slot, entity);
  } else if (slot.body !== null) {
    updateBody(host, slot, entity);
  }
  const collider = entity.collider;
  if (
    collider !== undefined && slot.collider !== null &&
    slot.colliderSnapshot.materialDiffers(collider)
  ) {
    const c = slot.collider;
    c.setFriction(collider.friction);
    c.setRestitution(collider.restitution);
    c.setFrictionCombineRule(combineRule(host, collider.frictionCombine));
    c.setRestitutionCombineRule(combineRule(host, collider.restitutionCombine));
    if (
      collider.density !== slot.colliderSnapshot.density && !((entity.rigidBody?.mass ?? 0) > 0)
    ) {
      c.setDensity(collider.density);
    }
    c.setActiveEvents(activeEvents(host, collider));
    c.setContactForceEventThreshold(collider.impactThreshold);
    const turnedOff = slot.contactEvents && !collider.contactEvents;
    slot.contactEvents = collider.contactEvents;
    if (turnedOff) host.contactEventsTurnedOff(slot);
    slot.colliderSnapshot.captureMaterial(collider);
  }
  // External writes to transform: teleport (kinematicPosition follows its transform as a target).
  if (slot.kind === "kinematicPosition") {
    if (slot.teleportPending) teleportDriven(host, slot, entity);
  } else if (slot.teleportPending || slot.transformChanged(transform)) {
    teleportSlot(host, slot, entity);
  }
  slot.teleportPending = false;
}

function updateBody(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const rigidBody = entity.rigidBody!;
  const body = slot.body!;
  bodyAxisLocks(rigidBody, host.perspective, scratchTranslation, scratchRotationLocks);
  slot.locksVersion = host.perspectiveVersion;
  if (
    !sameFlags(scratchTranslation, slot.lockTranslation) ||
    !sameFlags(scratchRotationLocks, slot.lockRotation)
  ) {
    if (scratchTranslation.z && !slot.lockTranslation.z) slot.lane = entity.transform!.position.z;
    copyFlags(slot.lockTranslation, scratchTranslation);
    copyFlags(slot.lockRotation, scratchRotationLocks);
    const t = slot.lockTranslation;
    const r = slot.lockRotation;
    body.setEnabledTranslations(!t.x, !t.y, !t.z, true);
    body.setEnabledRotations(!r.x, !r.y, !r.z, true);
    if (slot.dynamic) holdLockedAxes(host, slot);
  }
  const snapshot = slot.bodySnapshot;
  if (snapshot.propertiesDiffer(rigidBody)) {
    body.setLinearDamping(rigidBody.linearDamping);
    body.setAngularDamping(rigidBody.angularDamping);
    if (slot.dynamic) {
      body.setGravityScale(rigidBody.gravityScale, true);
      body.enableCcd(rigidBody.ccd);
      body.setDominanceGroup(rigidBody.dominance);
    }
    if (rigidBody.mass !== snapshot.mass) applyMass(slot, entity);
    snapshot.capture(rigidBody);
  }
  if (slot.dynamic && slot.velocityChanged(rigidBody)) {
    setBodyVelocities(slot, rigidBody.velocity, rigidBody.angularVelocity);
    slot.knowVelocities(rigidBody.velocity, rigidBody.angularVelocity);
  }
  syncJoint(host, slot, entity);
}

/**
 * Rapier's locks block forces, not the velocity a body already has: after a lock change the locked
 * components of its linear and angular velocity are zeroed, and a Z-locked body is put back on its
 * lane, so the Rapier body stays where writeback says it is (invariant P5). Dynamic bodies only.
 */
function holdLockedAxes(host: RapierHost, slot: RapierSlot): void {
  const body = slot.body!;
  zeroLocked(body.linvel(scratchVelocity), slot.lockTranslation);
  body.setLinvel(scratchVelocity, true);
  zeroLocked(body.angvel(scratchVelocity), slot.lockRotation);
  body.setAngvel(scratchVelocity, true);
  if (!slot.lockTranslation.z) return;
  toWorldPosition(scratchWorld, body.translation(scratchPosition), host.origin);
  if (scratchWorld.z === slot.lane) return;
  scratchWorld.z = slot.lane;
  body.setTranslation(toPhysicsPosition(scratchPosition, scratchWorld, host.origin), true);
  host.markBodyMoved();
}

/** mass > 0: the collider's mass is set so the total equals it; 0: back to collider density. */
function applyMass(slot: RapierSlot, entity: Entity): void {
  const mass = entity.rigidBody!.mass;
  if (slot.collider !== null) {
    if (mass > 0) slot.collider.setMass(mass);
    else slot.collider.setDensity(entity.collider!.density);
  } else {
    slot.body!.setAdditionalMass(mass, true);
  }
}

function updateCharacter(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const controller = entity.characterController!;
  const locked = characterLocksZ(controller, host.perspective);
  if (locked && !slot.lockTranslation.z) slot.lane = entity.transform!.position.z;
  slot.lockTranslation.z = locked;
  slot.locksVersion = host.perspectiveVersion;
  if (slot.controllerSnapshot.knobsDiffer(controller) && slot.kcc !== null) {
    configureCharacterControllers(slot.kcc, slot.carryKcc!, controller);
    slot.controllerSnapshot.captureKnobs(controller);
  }
}

/** Move a body, character or static collider to its `transform` (an external write, §4.3). */
export function teleportSlot(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const transform = entity.transform!;
  if (slot.kind === "static") {
    staticPose(host, transform, entity.collider!.offset, scratchPosition, scratchRotation);
    slot.collider!.setTranslation(scratchPosition);
    slot.collider!.setRotation(scratchRotation);
  } else if (slot.body !== null) {
    toPhysicsPosition(scratchPosition, transform.position, host.origin);
    slot.body.setTranslation(scratchPosition, true);
    host.markBodyMoved();
    if (slot.character) {
      slot.body.setNextKinematicTranslation(scratchPosition);
    } else {
      slot.body.setRotation(transform.rotation, true);
    }
  }
  if (slot.lockTranslation.z) slot.lane = transform.position.z;
  slot.knowTransform(transform.position, transform.rotation);
}

/** teleport() of a kinematicPosition body: move it there, with no drive velocity and no carry. */
function teleportDriven(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const transform = entity.transform!;
  const body = slot.body!;
  toPhysicsPosition(scratchPosition, transform.position, host.origin);
  body.setTranslation(scratchPosition, true);
  body.setRotation(transform.rotation, true);
  host.markBodyMoved();
  slot.target.x = slot.previousTarget.x = scratchPosition.x;
  slot.target.y = slot.previousTarget.y = scratchPosition.y;
  slot.target.z = slot.previousTarget.z = scratchPosition.z;
  quat.normalize(slot.targetRotation, transform.rotation);
  quat.normalize(slot.previousTargetRotation, transform.rotation);
  if (slot.lockTranslation.z) slot.lane = transform.position.z;
  slot.knowTransform(transform.position, transform.rotation);
}
