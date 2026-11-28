/**
 * Joints (PHY-15; M02 contract §6.3): one impulse joint per Entity with `rigidBody` + `joint`,
 * created when both bodies exist, limits and motor applied in place, rebuilt when the kind, the
 * other Entity, an anchor or the axis changes. Degrees become radians at the Rapier call.
 *
 * `other: null` joints attach to one shared fixed anchor body per World. When `other` is despawned,
 * Rapier removes the joint with its body; {@link forgetJointsTo} drops the reference so the joint
 * is recreated once `other` points to a live body again.
 *
 * @module
 */

import { degToRad, type Entity, type EntityId } from "@toyart/core";
import { physicsErrors } from "../physics_errors.ts";
import { toPhysicsPosition } from "../sync/origin_convert.ts";
import type { RapierHost } from "./rapier_host.ts";
import type { RapierSlot } from "./rapier_slots.ts";
import type { JointData, RapierVector, UnitImpulseJoint } from "./rapier_types.ts";

type JointComponent = NonNullable<Entity["joint"]>;

const scratchAnchor: RapierVector = { x: 0, y: 0, z: 0 };

/** Create, update or remove the joint of a body slot from its `joint` Component (every Tick). */
export function syncJoint(host: RapierHost, slot: RapierSlot, entity: Entity): void {
  const joint = entity.joint;
  if (joint === undefined) {
    removeJoint(host, slot);
    slot.jointRefusal = "";
    return;
  }
  if (
    slot.joint !== null &&
    (slot.jointSnapshot.structureDiffers(joint) ||
      joint.limits.enabled !== slot.jointSnapshot.limitsEnabled)
  ) removeJoint(host, slot);
  if (slot.joint === null) {
    createJoint(host, slot, joint);
    return;
  }
  if (slot.jointSnapshot.settingsDiffer(joint)) {
    applySettings(slot, joint);
    slot.jointSnapshot.captureSettings(joint);
  }
}

/** Remove the slot's joint from Rapier (when it still exists there). */
export function removeJoint(host: RapierHost, slot: RapierSlot): void {
  if (slot.joint === null) return;
  host.world.removeImpulseJoint(slot.joint, true);
  slot.joint = null;
  slot.jointSnapshot.present = false;
  host.counts.joints--;
}

/**
 * `entity` lost its body: every joint to it was removed by Rapier; forget them without Rapier
 * calls. Without joints it returns at once, so removing many bodies (despawn-all, Level unload)
 * does not scan every slot per removal.
 */
export function forgetJointsTo(host: RapierHost, entity: EntityId): void {
  if (host.counts.joints === 0) return;
  for (const slot of host.slots.values()) {
    if (slot.joint !== null && slot.jointSnapshot.other === entity) {
      slot.joint = null;
      slot.jointSnapshot.present = false;
      host.counts.joints--;
    }
  }
}

function refuse(host: RapierHost, slot: RapierSlot, reason: string): void {
  if (slot.jointRefusal === reason) return;
  slot.jointRefusal = reason;
  host.log.error(physicsErrors.invalidJoint({ entity: slot.entity, reason }));
}

function createJoint(host: RapierHost, slot: RapierSlot, joint: JointComponent): void {
  if (slot.body === null) return;
  const { kind, other, axis, limits } = joint;
  if (other === slot.entity) return refuse(host, slot, "other is the Entity itself");
  if (
    (kind === "revolute" || kind === "prismatic") && axis.x === 0 && axis.y === 0 && axis.z === 0
  ) {
    return refuse(host, slot, "the axis is zero");
  }
  if (kind !== "spherical" && limits.enabled && limits.min > limits.max) {
    return refuse(host, slot, `limits.min ${limits.min} exceeds limits.max ${limits.max}`);
  }
  let otherBody;
  if (other === null) {
    otherBody = host.anchorBody();
    toPhysicsPosition(scratchAnchor, joint.otherAnchor, host.origin);
  } else {
    if (!host.isAlive(other)) return; // waits until `other` points to a live body again
    const otherSlot = host.slots.get(other);
    if (otherSlot === undefined) {
      if (!host.hasBodyComponents(other)) refuse(host, slot, `Entity ${other} has no body`);
      return; // spawned in the same flush: its body follows, the next sync retries
    }
    if (otherSlot.body === null || otherSlot.character) {
      return refuse(host, slot, `Entity ${other} has no rigid body`);
    }
    otherBody = otherSlot.body;
    scratchAnchor.x = joint.otherAnchor.x;
    scratchAnchor.y = joint.otherAnchor.y;
    scratchAnchor.z = joint.otherAnchor.z;
  }
  const data = jointData(host, joint);
  // body1 = other (the parent frame), body2 = this body: limits and motors move this body relative
  // to `other` (positive angles turn it counterclockwise about the axis).
  const created = host.world.createImpulseJoint(data, otherBody, slot.body, true);
  created.setContactsEnabled(joint.contactsEnabled);
  slot.joint = created;
  slot.jointRefusal = "";
  slot.jointSnapshot.capture(joint);
  host.counts.joints++;
  applySettings(slot, joint);
}

function jointData(host: RapierHost, joint: JointComponent): JointData {
  const { JointData } = host.rapier;
  const anchor1 = { x: scratchAnchor.x, y: scratchAnchor.y, z: scratchAnchor.z };
  const anchor2 = { x: joint.anchor.x, y: joint.anchor.y, z: joint.anchor.z };
  const length = Math.hypot(joint.axis.x, joint.axis.y, joint.axis.z);
  const axis = length > 0
    ? { x: joint.axis.x / length, y: joint.axis.y / length, z: joint.axis.z / length }
    : { x: 0, y: 1, z: 0 };
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  switch (joint.kind) {
    case "fixed":
      return JointData.fixed(anchor1, identity, anchor2, identity);
    case "spherical":
      return JointData.spherical(anchor1, anchor2);
    case "revolute": {
      const data = JointData.revolute(anchor1, anchor2, axis);
      if (joint.limits.enabled) {
        data.limitsEnabled = true;
        data.limits = [degToRad(joint.limits.min), degToRad(joint.limits.max)];
      }
      return data;
    }
    case "prismatic": {
      const data = JointData.prismatic(anchor1, anchor2, axis);
      if (joint.limits.enabled) {
        data.limitsEnabled = true;
        data.limits = [joint.limits.min, joint.limits.max];
      }
      return data;
    }
  }
}

/** Limits and motor of revolute and prismatic joints, and contactsEnabled for every kind. */
function applySettings(slot: RapierSlot, joint: JointComponent): void {
  const created = slot.joint;
  if (created === null) return;
  created.setContactsEnabled(joint.contactsEnabled);
  if (joint.kind !== "revolute" && joint.kind !== "prismatic") return;
  const unit = created as UnitImpulseJoint;
  const toRapier = joint.kind === "revolute" ? degToRad : (value: number) => value;
  if (joint.limits.enabled) {
    unit.setLimits(toRapier(joint.limits.min), toRapier(joint.limits.max));
  }
  const motor = joint.motor;
  switch (motor.mode) {
    case "off":
      // configureMotor(0, 0, 0, 0) still brakes the joint (probed with 0.21); no force disables it.
      unit.setMotorMaxForce(0);
      return;
    case "velocity":
      unit.configureMotorVelocity(toRapier(motor.velocity), motor.damping);
      break;
    case "position":
      unit.configureMotorPosition(toRapier(motor.target), motor.stiffness, motor.damping);
      break;
  }
  unit.setMotorMaxForce(motor.maxForce);
}
