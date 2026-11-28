/**
 * Rapier bodies and colliders from Component data (PHY-02, PHY-03; M02 contract §4.3, §4.4, §4.6,
 * §5.3): body descriptors per kind (kinematic kinds as driven dynamic bodies), collider layers and
 * solver classes, the Character Controller's kinematic body, capsule and two KCCs, and removal.
 * Collider descriptors (events, hooks, collision types, materials) are in rapier_collider_desc.ts.
 *
 * Build problems are logged once per change and leave a "refused" slot (TAE6101, TAE6104, TAE6105,
 * TAE6106, TAE6201) or a body without collider (TAE6102 on a body).
 *
 * @module
 */

import {
  degToRad,
  didYouMean,
  type Entity,
  type Quat,
  quat,
  type ToyArtError,
  type Vec3,
  vec3,
} from "@toyart/core";
import { SOLVER_CLASS } from "../collision_layers.ts";
import { characterShapeValid } from "../components/character_controller.ts";
import { physicsErrors } from "../physics_errors.ts";
import { bodyAxisLocks, characterLocksZ, zeroLocked } from "../sync/axis_locks.ts";
import { toPhysicsPosition } from "../sync/origin_convert.ts";
import { desiredSlotKind } from "../sync/slot_record.ts";
import type { RapierHost } from "./rapier_host.ts";
import { forgetJointsTo, syncJoint } from "./rapier_joints.ts";
import type { RapierSlot } from "./rapier_slots.ts";
import type { RapierVector } from "./rapier_types.ts";
import { colliderDesc } from "./rapier_collider_desc.ts";
import {
  CHARACTER_OFFSET,
  characterColliderDesc,
  configureCharacterControllers,
} from "./rapier_character_config.ts";

/** Dominance of driven bodies: dynamic bodies never push them (§4.3). */
const DRIVEN_DOMINANCE = 127;

const scratchPosition: RapierVector = { x: 0, y: 0, z: 0 };
const scratchOffset: Vec3 = { x: 0, y: 0, z: 0 };
const scratchRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
const scratchOffsetRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
const scratchVelocity: RapierVector = { x: 0, y: 0, z: 0 };

/** Build the Rapier objects of a fresh (or emptied) slot from the Entity's Component data. */
export function buildSlot(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const desired = desiredSlotKind(entity);
  slot.captureBuildInputs(entity, desired);
  const transform = entity.transform;
  if (transform === undefined || desired === "none") return;
  slot.knowTransform(transform.position, transform.rotation);
  if (entity.rigidBody !== undefined) {
    slot.knowVelocities(entity.rigidBody.velocity, entity.rigidBody.angularVelocity);
  } else {
    slot.knowVelocities(ZERO, ZERO);
  }
  slot.lane = transform.position.z;
  if (desired === "conflict") {
    return refuse(host, slot, "TAE6105", () =>
      physicsErrors.conflictingPhysicsComponents({
        entity: slot.entity,
        components: [entity.rigidBody ? "rigidBody" : "", entity.collider ? "collider" : ""]
          .filter((name) => name !== ""),
      }));
  }
  if (desired === "character") return buildCharacter(host, slot, entity);
  if (desired === "static") return buildStatic(host, slot, entity);
  return buildBody(host, slot, entity);
}

const ZERO: Readonly<Vec3> = Object.freeze({ x: 0, y: 0, z: 0 });

function refuse(
  host: RapierHost,
  slot: RapierSlot,
  code: string,
  error: () => ToyArtError,
  level: "warn" | "error" = "error",
): void {
  slot.kind = "refused";
  slot.refusal = code;
  host.log[level](error());
}

/** Layer index of `layer`, or -1 after logging TAE6101 (did-you-mean). */
function layerIndex(host: RapierHost, slot: RapierSlot, layer: string, site: string): number {
  const index = host.layers.indexOf(layer);
  if (index >= 0) return index;
  refuse(host, slot, "TAE6101", () =>
    physicsErrors.unknownCollisionLayer({
      layer,
      site: `${site} of Entity ${slot.entity}`,
      candidates: didYouMean(layer, host.layers.names),
    }));
  return -1;
}

function buildStatic(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const collider = entity.collider!;
  const index = layerIndex(host, slot, collider.layer, "collider.layer");
  if (index < 0) return;
  const desc = colliderDesc(host, slot, entity, false);
  if (desc === null) {
    slot.kind = "refused";
    return;
  }
  const transform = entity.transform!;
  staticPose(host, transform, collider.offset, scratchPosition, scratchRotation);
  desc.setTranslation(scratchPosition.x, scratchPosition.y, scratchPosition.z);
  desc.setRotation(scratchRotation);
  desc.setSolverGroups(SOLVER_CLASS.STATIC);
  slot.kind = "static";
  slot.collider = host.world.createCollider(desc);
  finishCollider(host, slot, index);
}

/**
 * World pose of a body-less collider: transform × offset (offset position scaled like the shape),
 * origin-relative.
 */
export function staticPose(
  host: RapierHost,
  transform: NonNullable<Entity["transform"]>,
  offset: NonNullable<Entity["collider"]>["offset"],
  outPosition: RapierVector,
  outRotation: Quat,
): void {
  offsetPose(offset, transform.scale, scratchOffset, scratchOffsetRotation);
  vec3.applyQuat(scratchOffset, scratchOffset, transform.rotation);
  toPhysicsPosition(outPosition, transform.position, host.origin);
  outPosition.x += scratchOffset.x;
  outPosition.y += scratchOffset.y;
  outPosition.z += scratchOffset.z;
  quat.multiply(outRotation, transform.rotation, scratchOffsetRotation);
}

/** Collider offset relative to its body: position × scale, rotation from Euler degrees. */
function offsetPose(
  offset: NonNullable<Entity["collider"]>["offset"],
  scale: Readonly<Vec3>,
  outPosition: Vec3,
  outRotation: Quat,
): void {
  outPosition.x = offset.position.x * scale.x;
  outPosition.y = offset.position.y * scale.y;
  outPosition.z = offset.position.z * scale.z;
  quat.fromEulerDeg(outRotation, offset.rotationDeg.x, offset.rotationDeg.y, offset.rotationDeg.z);
}

function buildBody(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const body = entity.rigidBody!;
  const transform = entity.transform!;
  if (entity.parent !== undefined) {
    return refuse(
      host,
      slot,
      "TAE6104",
      () => physicsErrors.physicsBodyWithParent({ entity: slot.entity }),
      "warn",
    );
  }
  const collider = entity.collider;
  let index = -1;
  if (collider !== undefined) {
    index = layerIndex(host, slot, collider.layer, "collider.layer");
    if (index < 0) return;
  }
  const { RigidBodyDesc } = host.rapier;
  const driven = body.kind === "kinematicPosition" || body.kind === "kinematicVelocity";
  const desc = body.kind === "fixed" ? RigidBodyDesc.fixed() : RigidBodyDesc.dynamic();
  slot.kind = body.kind;
  bodyAxisLocks(body, host.perspective, slot.lockTranslation, slot.lockRotation);
  slot.locksVersion = host.perspectiveVersion;
  toPhysicsPosition(scratchPosition, transform.position, host.origin);
  desc.setTranslation(scratchPosition.x, scratchPosition.y, scratchPosition.z)
    .setRotation(transform.rotation)
    .setLinearDamping(body.linearDamping)
    .setAngularDamping(body.angularDamping)
    .enabledTranslations(
      !slot.lockTranslation.x,
      !slot.lockTranslation.y,
      !slot.lockTranslation.z,
    )
    .enabledRotations(!slot.lockRotation.x, !slot.lockRotation.y, !slot.lockRotation.z);
  if (driven) {
    desc.setGravityScale(0).setDominanceGroup(DRIVEN_DOMINANCE).setCanSleep(false)
      .setCcdEnabled(false);
  } else if (body.kind === "dynamic") {
    linearVelocity(body.velocity, slot);
    desc.setGravityScale(body.gravityScale).setCanSleep(body.canSleep)
      .setSleeping(body.startAsleep).setCcdEnabled(body.ccd).setDominanceGroup(body.dominance)
      .setLinvel(scratchVelocity.x, scratchVelocity.y, scratchVelocity.z)
      .setAngvel(angularVelocity(body.angularVelocity, slot));
  }
  slot.body = host.world.createRigidBody(desc);
  slot.sleepPending = body.kind === "dynamic" && body.startAsleep;
  if (slot.sleepPending) host.createdAsleep.push(slot);
  host.counts.bodies++;
  slot.target.x = slot.previousTarget.x = scratchPosition.x;
  slot.target.y = slot.previousTarget.y = scratchPosition.y;
  slot.target.z = slot.previousTarget.z = scratchPosition.z;
  copyQuat(slot.targetRotation, transform.rotation);
  copyQuat(slot.previousTargetRotation, transform.rotation);
  if (collider !== undefined) {
    const cdesc = colliderDesc(host, slot, entity, body.kind === "dynamic");
    if (cdesc !== null) {
      offsetPose(collider.offset, transform.scale, scratchOffset, scratchOffsetRotation);
      cdesc.setTranslation(scratchOffset.x, scratchOffset.y, scratchOffset.z)
        .setRotation(scratchOffsetRotation)
        .setSolverGroups(
          driven
            ? SOLVER_CLASS.DRIVEN
            : body.kind === "fixed"
            ? SOLVER_CLASS.STATIC
            : SOLVER_CLASS.DEFAULT,
        );
      if (body.mass > 0) cdesc.setMass(body.mass);
      slot.collider = host.world.createCollider(cdesc, slot.body);
      finishCollider(host, slot, index);
    }
  }
  if (body.mass > 0 && slot.collider === null) slot.body.setAdditionalMass(body.mass, true);
  syncJoint(host, slot, entity);
}

/** Collider facts the hooks and the drain read, collision groups, counters, handle map. */
function finishCollider(host: RapierHost, slot: RapierSlot, index: number): void {
  const collider = slot.collider!;
  slot.layerIndex = index;
  slot.collisionGroups = host.layers.collisionGroups(index);
  collider.setCollisionGroups(slot.collisionGroups);
  host.counts.colliders++;
  host.registerCollider(slot);
}

function buildCharacter(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const controller = entity.characterController!;
  const transform = entity.transform!;
  if (!characterShapeValid(controller)) {
    return refuse(host, slot, "TAE6201", () =>
      physicsErrors.invalidCharacterShape({
        entity: slot.entity,
        height: controller.height,
        radius: controller.radius,
      }));
  }
  const index = layerIndex(host, slot, controller.layer, "characterController.layer");
  if (index < 0) return;
  slot.kind = "character";
  slot.lockTranslation.z = characterLocksZ(controller, host.perspective);
  slot.locksVersion = host.perspectiveVersion;
  toPhysicsPosition(scratchPosition, transform.position, host.origin);
  slot.body = host.world.createRigidBody(
    host.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(
      scratchPosition.x,
      scratchPosition.y,
      scratchPosition.z,
    ),
  );
  slot.characterHeight = controller.height;
  slot.characterRadius = controller.radius;
  const desc = characterColliderDesc(host.rapier, controller, host.layers.collisionGroups(index));
  slot.collider = host.world.createCollider(desc, slot.body);
  slot.shapeKind = "capsule";
  slot.parts = [{
    kind: "capsule",
    size: { x: controller.radius, y: controller.height, z: 0 },
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  }];
  finishCollider(host, slot, index);
  slot.kcc = host.world.createCharacterController(CHARACTER_OFFSET);
  slot.carryKcc = host.world.createCharacterController(CHARACTER_OFFSET);
  configureCharacterControllers(slot.kcc, slot.carryKcc, controller);
  host.counts.characters++;
}

/**
 * Remove every Rapier object of a slot (the slot already left the maps). Joints of other bodies
 * to this body are forgotten (Rapier removes them with the body).
 */
export function destroySlot(host: RapierHost, slot: RapierSlot): void {
  const world = host.world;
  if (slot.kcc !== null) world.removeCharacterController(slot.kcc);
  if (slot.carryKcc !== null) world.removeCharacterController(slot.carryKcc);
  if (slot.joint !== null) host.counts.joints--;
  if (slot.body !== null) {
    world.removeRigidBody(slot.body);
    if (slot.character) host.counts.characters--;
    else host.counts.bodies--;
    forgetJointsTo(host, slot.entity);
  } else if (slot.collider !== null) {
    world.removeCollider(slot.collider, true);
  }
  if (slot.collider !== null) host.counts.colliders--;
  if (slot.oneWay) host.counts.oneWay--;
  slot.body = null;
  slot.collider = null;
  slot.kcc = null;
  slot.carryKcc = null;
  slot.joint = null;
}

/** Linear velocity with locked components zeroed, into the shared scratch vector. */
function linearVelocity(velocity: Readonly<Vec3>, slot: RapierSlot): RapierVector {
  scratchVelocity.x = velocity.x;
  scratchVelocity.y = velocity.y;
  scratchVelocity.z = velocity.z;
  zeroLocked(scratchVelocity, slot.lockTranslation);
  return scratchVelocity;
}

const scratchAngular: RapierVector = { x: 0, y: 0, z: 0 };

/** Angular velocity in rad/s with locked components zeroed. */
function angularVelocity(degPerS: Readonly<Vec3>, slot: RapierSlot): RapierVector {
  scratchAngular.x = degToRad(degPerS.x);
  scratchAngular.y = degToRad(degPerS.y);
  scratchAngular.z = degToRad(degPerS.z);
  zeroLocked(scratchAngular, slot.lockRotation);
  return scratchAngular;
}

/** Set a body's velocities from Component values (locked components zeroed), waking it. */
export function setBodyVelocities(
  slot: RapierSlot,
  velocity: Readonly<Vec3>,
  degPerS: Readonly<Vec3>,
): void {
  const body = slot.body;
  if (body === null) return;
  slot.sleepPending = false;
  body.setLinvel(linearVelocity(velocity, slot), true);
  body.setAngvel(angularVelocity(degPerS, slot), true);
}

function copyQuat(out: Quat, q: Readonly<Quat>): void {
  out.x = q.x;
  out.y = q.y;
  out.z = q.z;
  out.w = q.w;
}
